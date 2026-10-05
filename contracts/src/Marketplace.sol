// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {
    AccessControlDefaultAdminRulesUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/extensions/AccessControlDefaultAdminRulesUpgradeable.sol";
import {PausableUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import {EIP712Upgradeable} from "@openzeppelin/contracts-upgradeable/utils/cryptography/EIP712Upgradeable.sol";
import {SkillCollection} from "./SkillCollection.sol";
import {SkillRegistry} from "./SkillRegistry.sol";

/// @title Marketplace
/// @notice Primary sale of skill and skin NFTs (mint on purchase) plus signed vouchers that turn
/// off-chain credits into items. No wagering of any kind. UUPS proxy.
contract Marketplace is
    Initializable,
    AccessControlDefaultAdminRulesUpgradeable,
    PausableUpgradeable,
    ReentrancyGuard,
    EIP712Upgradeable,
    UUPSUpgradeable
{
    /// @notice Opens sales (held by the SkillFactory).
    bytes32 public constant SALES_ROLE = keccak256("SALES_ROLE");
    /// @notice Signs vouchers (the game server's signer key).
    bytes32 public constant VOUCHER_SIGNER_ROLE = keccak256("VOUCHER_SIGNER_ROLE");

    bytes32 public constant VOUCHER_TYPEHASH =
        keccak256("Voucher(address to,uint256 id,uint256 amount,uint256 nonce,uint256 deadline)");

    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_SCARCITY_BPS = 20_000;
    uint256 public constant MAX_DISCOUNT_BPS = 5_000;
    uint256 public constant MIN_DECAY_INTERVAL = 1 hours;

    struct Sale {
        uint128 basePrice;
        uint64 lastPurchaseAt;
        uint32 maxPerTx;
        uint32 maxPerWallet; // 0 = unlimited
        bool open;
    }

    struct PricingParams {
        uint16 scarcityBps; // premium at sold-out, in bps of basePrice
        uint32 decayInterval; // seconds per drought step
        uint16 decayStepBps; // discount per full interval without a purchase
        uint16 maxDiscountBps; // discount ceiling
    }

    struct Voucher {
        address to;
        uint256 id;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    /// @custom:storage-location erc7201:thebingofi.storage.Marketplace
    struct MarketplaceStorage {
        SkillRegistry registry;
        SkillCollection collection;
        address treasury;
        PricingParams pricing;
        mapping(uint256 id => Sale) sales;
        mapping(uint256 id => mapping(address wallet => uint256)) purchased;
        mapping(uint256 nonce => bool) nonceUsed;
    }

    // keccak256(abi.encode(uint256(keccak256("thebingofi.storage.Marketplace")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_LOCATION = 0xe71cad4dbc268459fc6b874290eeb155d1f2ed5e78e454052eef64f3f6b4d000;

    error ZeroAddress();
    error UnknownSkill(uint256 id);
    error NotConfigured(uint256 id);
    error SaleExists(uint256 id);
    error SaleNotFound(uint256 id);
    error SaleClosed(uint256 id);
    error SkillInactive(uint256 id);
    error InvalidPrice();
    error InvalidLimits();
    error InvalidPricingParams();
    error InvalidAmount(uint256 amount);
    error SoldOut(uint256 id, uint256 requested, uint256 remaining);
    error WalletLimitExceeded(uint256 id, uint256 requested, uint256 remaining);
    error PriceAboveMax(uint256 total, uint256 maxTotal);
    error InsufficientPayment(uint256 total, uint256 paid);
    error Expired(uint256 deadline);
    error NonceUsed(uint256 nonce);
    error InvalidSigner(address signer);
    error RefundFailed();
    error WithdrawFailed();

    event SaleCreated(uint256 indexed id, uint128 basePrice, uint32 maxPerTx, uint32 maxPerWallet);
    event SaleOpenSet(uint256 indexed id, bool open);
    event SaleLimitsSet(uint256 indexed id, uint32 maxPerTx, uint32 maxPerWallet);
    event PricingParamsUpdated(uint16 scarcityBps, uint32 decayInterval, uint16 decayStepBps, uint16 maxDiscountBps);
    event Purchased(address indexed buyer, uint256 indexed id, uint256 amount, uint256 total);
    event VoucherRedeemed(
        address indexed to, uint256 indexed id, uint256 amount, uint256 indexed nonce, address signer
    );
    event TreasuryUpdated(address indexed treasury);
    event Withdrawn(address indexed treasury, uint256 amount);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        address admin,
        uint48 adminDelay,
        address treasury_,
        SkillRegistry registry_,
        SkillCollection collection_
    ) external initializer {
        if (treasury_ == address(0) || address(registry_) == address(0) || address(collection_) == address(0)) {
            revert ZeroAddress();
        }
        __AccessControlDefaultAdminRules_init(adminDelay, admin);
        __Pausable_init();
        __EIP712_init("TheBingoFi Marketplace", "1");

        MarketplaceStorage storage $ = _getStorage();
        $.registry = registry_;
        $.collection = collection_;
        _setTreasury(treasury_);
        // Defaults: +100% at sold-out; 5% off per idle day, capped at 50%.
        _setPricingParams(10_000, 1 days, 500, 5_000);
    }

    // ---------------------------------------------------------------- sales admin

    /// @notice Open a sale for a registered, configured id. The drought clock starts now.
    function createSale(uint256 id, uint128 basePrice, uint32 maxPerTx, uint32 maxPerWallet)
        external
        onlyRole(SALES_ROLE)
    {
        MarketplaceStorage storage $ = _getStorage();
        if (!$.registry.exists(id)) revert UnknownSkill(id);
        if (!$.collection.configured(id)) revert NotConfigured(id);
        if ($.sales[id].basePrice != 0) revert SaleExists(id);
        if (basePrice == 0) revert InvalidPrice();
        if (maxPerTx == 0) revert InvalidLimits();

        $.sales[id] = Sale({
            basePrice: basePrice,
            lastPurchaseAt: uint64(block.timestamp),
            maxPerTx: maxPerTx,
            maxPerWallet: maxPerWallet,
            open: true
        });
        emit SaleCreated(id, basePrice, maxPerTx, maxPerWallet);
    }

    function setSaleOpen(uint256 id, bool open) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _sale(id).open = open;
        emit SaleOpenSet(id, open);
    }

    function setSaleLimits(uint256 id, uint32 maxPerTx, uint32 maxPerWallet) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Sale storage sale = _sale(id);
        if (maxPerTx == 0) revert InvalidLimits();
        sale.maxPerTx = maxPerTx;
        sale.maxPerWallet = maxPerWallet;
        emit SaleLimitsSet(id, maxPerTx, maxPerWallet);
    }

    function setPricingParams(uint16 scarcityBps, uint32 decayInterval, uint16 decayStepBps, uint16 maxDiscountBps)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        _setPricingParams(scarcityBps, decayInterval, decayStepBps, maxDiscountBps);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (treasury_ == address(0)) revert ZeroAddress();
        _setTreasury(treasury_);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- pricing

    /// @notice Total cost of the next `amount` units. Unit i (0-based) costs
    /// base + base * scarcityBps * (minted + i) / (maxSupply * BPS); the drought
    /// discount applies to the first unit only.
    function quote(uint256 id, uint256 amount) public view returns (uint256) {
        Sale storage sale = _sale(id);
        if (amount == 0) revert InvalidAmount(amount);
        return _quote(id, sale, amount);
    }

    /// @notice Price of the next single unit.
    function priceOf(uint256 id) external view returns (uint256) {
        return quote(id, 1);
    }

    // ---------------------------------------------------------------- purchase

    /// @notice Buy `amount` units at most `maxTotal` wei before `deadline`; excess ETH is refunded.
    function buy(uint256 id, uint256 amount, uint256 maxTotal, uint256 deadline)
        external
        payable
        nonReentrant
        whenNotPaused
    {
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp > deadline) revert Expired(deadline);
        MarketplaceStorage storage $ = _getStorage();
        Sale storage sale = _sale(id);
        if (!sale.open) revert SaleClosed(id);
        if (!$.registry.isActive(id)) revert SkillInactive(id);
        if (amount == 0 || amount > sale.maxPerTx) revert InvalidAmount(amount);

        uint256 bought = $.purchased[id][msg.sender];
        uint256 walletCap = sale.maxPerWallet;
        if (walletCap != 0 && bought + amount > walletCap) {
            revert WalletLimitExceeded(id, amount, walletCap > bought ? walletCap - bought : 0);
        }

        uint256 total = _quote(id, sale, amount);
        if (total > maxTotal) revert PriceAboveMax(total, maxTotal);
        if (msg.value < total) revert InsufficientPayment(total, msg.value);

        $.purchased[id][msg.sender] = bought + amount;
        sale.lastPurchaseAt = uint64(block.timestamp);
        emit Purchased(msg.sender, id, amount, total);

        $.collection.mint(msg.sender, id, amount);

        uint256 refund = msg.value - total;
        if (refund > 0) {
            (bool ok,) = msg.sender.call{value: refund}("");
            if (!ok) revert RefundFailed();
        }
    }

    /// @notice Mint a server-signed voucher. Anyone may submit it; the items always go to `voucher.to`.
    function redeem(Voucher calldata voucher, bytes calldata signature) external nonReentrant whenNotPaused {
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp > voucher.deadline) revert Expired(voucher.deadline);
        MarketplaceStorage storage $ = _getStorage();
        if ($.nonceUsed[voucher.nonce]) revert NonceUsed(voucher.nonce);

        bytes32 structHash = keccak256(
            abi.encode(VOUCHER_TYPEHASH, voucher.to, voucher.id, voucher.amount, voucher.nonce, voucher.deadline)
        );
        address signer = ECDSA.recover(_hashTypedDataV4(structHash), signature);
        if (!hasRole(VOUCHER_SIGNER_ROLE, signer)) revert InvalidSigner(signer);
        if (!$.registry.isActive(voucher.id)) revert SkillInactive(voucher.id);
        if (voucher.amount == 0) revert InvalidAmount(0);

        $.nonceUsed[voucher.nonce] = true;
        emit VoucherRedeemed(voucher.to, voucher.id, voucher.amount, voucher.nonce, signer);

        $.collection.mint(voucher.to, voucher.id, voucher.amount);
    }

    /// @notice Send the whole balance to the treasury. Callable by anyone.
    function withdraw() external nonReentrant {
        address to = _getStorage().treasury;
        uint256 amount = address(this).balance;
        emit Withdrawn(to, amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert WithdrawFailed();
    }

    // ---------------------------------------------------------------- views

    function registry() external view returns (SkillRegistry) {
        return _getStorage().registry;
    }

    function collection() external view returns (SkillCollection) {
        return _getStorage().collection;
    }

    function treasury() external view returns (address) {
        return _getStorage().treasury;
    }

    function pricingParams() external view returns (PricingParams memory) {
        return _getStorage().pricing;
    }

    /// @notice Sale state; basePrice 0 means no sale exists for the id.
    function sales(uint256 id) external view returns (Sale memory) {
        return _getStorage().sales[id];
    }

    function purchased(uint256 id, address wallet) external view returns (uint256) {
        return _getStorage().purchased[id][wallet];
    }

    function nonceUsed(uint256 nonce) external view returns (bool) {
        return _getStorage().nonceUsed[nonce];
    }

    /// @notice EIP-712 digest a VOUCHER_SIGNER_ROLE key signs.
    function voucherDigest(Voucher calldata voucher) external view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(VOUCHER_TYPEHASH, voucher.to, voucher.id, voucher.amount, voucher.nonce, voucher.deadline)
            )
        );
    }

    // ---------------------------------------------------------------- internals

    function _quote(uint256 id, Sale storage sale, uint256 amount) private view returns (uint256 total) {
        MarketplaceStorage storage $ = _getStorage();
        uint256 minted = $.collection.totalSupply(id);
        uint256 supply = $.collection.maxSupply(id);
        if (amount > supply - minted) revert SoldOut(id, amount, supply - minted);

        PricingParams memory p = $.pricing;
        uint256 base = sale.basePrice;
        uint256 scale = supply * BPS;
        // Sum of the ramp over every unit, floored once: no per-unit rounding drift.
        total = base * (amount * scale + p.scarcityBps * (amount * minted + amount * (amount - 1) / 2)) / scale;

        // Whole intervals only: half an idle interval earns no discount.
        // forge-lint: disable-next-line(divide-before-multiply)
        uint256 discountBps = ((block.timestamp - sale.lastPurchaseAt) / p.decayInterval) * p.decayStepBps;
        if (discountBps > p.maxDiscountBps) discountBps = p.maxDiscountBps;
        uint256 firstUnit = base + base * p.scarcityBps * minted / scale;
        total -= firstUnit * discountBps / BPS;
    }

    function _setPricingParams(uint16 scarcityBps, uint32 decayInterval, uint16 decayStepBps, uint16 maxDiscountBps)
        private
    {
        if (
            scarcityBps > MAX_SCARCITY_BPS || maxDiscountBps > MAX_DISCOUNT_BPS || decayInterval < MIN_DECAY_INTERVAL
                || decayStepBps > maxDiscountBps
        ) revert InvalidPricingParams();
        _getStorage().pricing = PricingParams(scarcityBps, decayInterval, decayStepBps, maxDiscountBps);
        emit PricingParamsUpdated(scarcityBps, decayInterval, decayStepBps, maxDiscountBps);
    }

    function _setTreasury(address treasury_) private {
        _getStorage().treasury = treasury_;
        emit TreasuryUpdated(treasury_);
    }

    function _sale(uint256 id) private view returns (Sale storage sale) {
        sale = _getStorage().sales[id];
        if (sale.basePrice == 0) revert SaleNotFound(id);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function _getStorage() private pure returns (MarketplaceStorage storage $) {
        assembly {
            $.slot := STORAGE_LOCATION
        }
    }
}
