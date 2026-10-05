// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {BaseTest} from "./BaseTest.sol";
import {Marketplace} from "../src/Marketplace.sol";
import {SkillCollection} from "../src/SkillCollection.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {MarketplaceV2Mock} from "./mocks/UpgradeMocks.sol";
import {NoEtherReceiver, ReentrantBuyer} from "./mocks/Receivers.sol";

contract MarketplaceTest is BaseTest {
    uint256 internal constant BPS = 10_000;
    address internal seller = makeAddr("seller");

    function setUp() public override {
        super.setUp();
        bytes32 salesRole = marketplace.SALES_ROLE();
        vm.prank(admin);
        marketplace.grantRole(salesRole, seller);
    }

    function _adminErr(address who) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            IAccessControl.AccessControlUnauthorizedAccount.selector, who, marketplace.DEFAULT_ADMIN_ROLE()
        );
    }

    /// @dev Per-unit floored reference for quote().
    function _naiveQuote(uint256 base, uint256 k, uint256 supply, uint256 minted, uint256 amount, uint256 discountBps)
        internal
        pure
        returns (uint256 total)
    {
        uint256 first;
        for (uint256 i = 0; i < amount; ++i) {
            uint256 unit = base + base * k * (minted + i) / (supply * BPS);
            if (i == 0) first = unit;
            total += unit;
        }
        total -= first * discountBps / BPS;
    }

    // ---------------------------------------------------------------- initialize

    function test_Initialize() public view {
        assertEq(marketplace.defaultAdmin(), admin);
        assertEq(marketplace.defaultAdminDelay(), ADMIN_DELAY);
        assertEq(marketplace.treasury(), treasury);
        assertEq(address(marketplace.registry()), address(registry));
        assertEq(address(marketplace.collection()), address(collection));
        assertFalse(marketplace.paused());

        Marketplace.PricingParams memory p = marketplace.pricingParams();
        assertEq(p.scarcityBps, 10_000);
        assertEq(p.decayInterval, 1 days);
        assertEq(p.decayStepBps, 500);
        assertEq(p.maxDiscountBps, 5_000);

        (, string memory name, string memory version, uint256 chainId, address verifying,,) = marketplace.eip712Domain();
        assertEq(name, "TheBingoFi Marketplace");
        assertEq(version, "1");
        assertEq(chainId, block.chainid);
        assertEq(verifying, address(marketplace));
    }

    function test_Initialize_RevertsOnZeroAddresses() public {
        address impl = address(new Marketplace());
        vm.expectRevert(Marketplace.ZeroAddress.selector);
        new ERC1967Proxy(
            impl, abi.encodeCall(Marketplace.initialize, (admin, ADMIN_DELAY, address(0), registry, collection))
        );
        vm.expectRevert(Marketplace.ZeroAddress.selector);
        new ERC1967Proxy(
            impl,
            abi.encodeCall(
                Marketplace.initialize, (admin, ADMIN_DELAY, treasury, SkillRegistry(address(0)), collection)
            )
        );
        vm.expectRevert(Marketplace.ZeroAddress.selector);
        new ERC1967Proxy(
            impl,
            abi.encodeCall(
                Marketplace.initialize, (admin, ADMIN_DELAY, treasury, registry, SkillCollection(address(0)))
            )
        );
    }

    function test_Initialize_CannotRunTwice() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        marketplace.initialize(stranger, 0, stranger, registry, collection);
    }

    function test_Initialize_DisabledOnImplementation() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        Marketplace(marketplaceImpl).initialize(stranger, 0, stranger, registry, collection);
    }

    function test_StorageLocation_MatchesErc7201() public view {
        bytes32 slot =
            keccak256(abi.encode(uint256(keccak256("thebingofi.storage.Marketplace")) - 1)) & ~bytes32(uint256(0xff));
        // registry is the first field of the namespaced struct.
        assertEq(address(uint160(uint256(vm.load(address(marketplace), slot)))), address(registry));
    }

    // ---------------------------------------------------------------- createSale

    function test_CreateSale_ViaFactory() public {
        vm.expectEmit(address(marketplace));
        emit Marketplace.SaleCreated(1, 0.01 ether, 2, 3);
        uint256 id = _release(10, 0.01 ether, 2, 3);

        Marketplace.Sale memory sale = marketplace.sales(id);
        assertEq(sale.basePrice, 0.01 ether);
        assertEq(sale.lastPurchaseAt, block.timestamp);
        assertEq(sale.maxPerTx, 2);
        assertEq(sale.maxPerWallet, 3);
        assertTrue(sale.open);
    }

    function test_CreateSale_RevertsWithoutRole() public {
        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, marketplace.SALES_ROLE()
            )
        );
        vm.prank(stranger);
        marketplace.createSale(id, 1, 1, 0);
    }

    function test_CreateSale_RevertsOnUnknownSkill() public {
        vm.expectRevert(abi.encodeWithSelector(Marketplace.UnknownSkill.selector, 99));
        vm.prank(seller);
        marketplace.createSale(99, 1, 1, 0);
    }

    function test_CreateSale_RevertsWhenNotConfigured() public {
        bytes32 role = registry.REGISTRAR_ROLE();
        vm.prank(admin);
        registry.grantRole(role, seller);
        vm.startPrank(seller);
        uint256 id = registry.register(_skillDef("WILD_DAUB"));
        vm.expectRevert(abi.encodeWithSelector(Marketplace.NotConfigured.selector, id));
        marketplace.createSale(id, 1, 1, 0);
        vm.stopPrank();
    }

    function test_CreateSale_RevertsWhenSaleExists() public {
        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleExists.selector, id));
        vm.prank(seller);
        marketplace.createSale(id, 1, 1, 0);
    }

    function test_CreateSale_ValidatesPriceAndLimits() public {
        vm.prank(admin);
        uint256 id = factory.createSkill(_skinDef(), 5, true, 0, 0, 0); // voucher-only
        assertEq(marketplace.sales(id).basePrice, 0);

        vm.startPrank(seller);
        vm.expectRevert(Marketplace.InvalidPrice.selector);
        marketplace.createSale(id, 0, 1, 0);
        vm.expectRevert(Marketplace.InvalidLimits.selector);
        marketplace.createSale(id, 1, 0, 0);
        marketplace.createSale(id, 1, 1, 0);
        vm.stopPrank();
        assertEq(marketplace.sales(id).basePrice, 1);
    }

    // ---------------------------------------------------------------- sale admin

    function test_SetSaleOpen() public {
        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectEmit(address(marketplace));
        emit Marketplace.SaleOpenSet(id, false);
        vm.prank(admin);
        marketplace.setSaleOpen(id, false);
        assertFalse(marketplace.sales(id).open);
    }

    function test_SetSaleOpen_Reverts() public {
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleNotFound.selector, 9));
        vm.prank(admin);
        marketplace.setSaleOpen(9, true);

        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectRevert(_adminErr(stranger));
        vm.prank(stranger);
        marketplace.setSaleOpen(id, false);
    }

    function test_SetSaleLimits() public {
        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectEmit(address(marketplace));
        emit Marketplace.SaleLimitsSet(id, 4, 6);
        vm.prank(admin);
        marketplace.setSaleLimits(id, 4, 6);
        assertEq(marketplace.sales(id).maxPerTx, 4);
        assertEq(marketplace.sales(id).maxPerWallet, 6);
    }

    function test_SetSaleLimits_Reverts() public {
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleNotFound.selector, 9));
        vm.prank(admin);
        marketplace.setSaleLimits(9, 1, 0);

        uint256 id = _release(10, 0.01 ether, 1, 0);
        vm.expectRevert(Marketplace.InvalidLimits.selector);
        vm.prank(admin);
        marketplace.setSaleLimits(id, 0, 0);

        vm.expectRevert(_adminErr(stranger));
        vm.prank(stranger);
        marketplace.setSaleLimits(id, 1, 0);
    }

    function test_SetPricingParams() public {
        vm.expectEmit(address(marketplace));
        emit Marketplace.PricingParamsUpdated(20_000, 1 hours, 5_000, 5_000);
        vm.prank(admin);
        marketplace.setPricingParams(20_000, 1 hours, 5_000, 5_000);
        Marketplace.PricingParams memory p = marketplace.pricingParams();
        assertEq(p.scarcityBps, 20_000);
        assertEq(p.decayInterval, 1 hours);
        assertEq(p.decayStepBps, 5_000);
        assertEq(p.maxDiscountBps, 5_000);
    }

    function test_SetPricingParams_EnforcesBounds() public {
        vm.startPrank(admin);
        vm.expectRevert(Marketplace.InvalidPricingParams.selector);
        marketplace.setPricingParams(20_001, 1 days, 500, 5_000);
        vm.expectRevert(Marketplace.InvalidPricingParams.selector);
        marketplace.setPricingParams(10_000, 1 days, 500, 5_001);
        vm.expectRevert(Marketplace.InvalidPricingParams.selector);
        marketplace.setPricingParams(10_000, 1 hours - 1, 500, 5_000);
        vm.expectRevert(Marketplace.InvalidPricingParams.selector);
        marketplace.setPricingParams(10_000, 1 days, 1_001, 1_000);
        vm.stopPrank();

        vm.expectRevert(_adminErr(stranger));
        vm.prank(stranger);
        marketplace.setPricingParams(10_000, 1 days, 500, 5_000);
    }

    function test_SetTreasury() public {
        vm.expectEmit(address(marketplace));
        emit Marketplace.TreasuryUpdated(stranger);
        vm.prank(admin);
        marketplace.setTreasury(stranger);
        assertEq(marketplace.treasury(), stranger);
    }

    function test_SetTreasury_Reverts() public {
        vm.expectRevert(Marketplace.ZeroAddress.selector);
        vm.prank(admin);
        marketplace.setTreasury(address(0));

        vm.expectRevert(_adminErr(stranger));
        vm.prank(stranger);
        marketplace.setTreasury(stranger);
    }

    function test_Pause_OnlyAdmin() public {
        vm.startPrank(stranger);
        vm.expectRevert(_adminErr(stranger));
        marketplace.pause();
        vm.expectRevert(_adminErr(stranger));
        marketplace.unpause();
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- quote

    function test_Quote_Reverts() public {
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleNotFound.selector, 9));
        marketplace.quote(9, 1);

        uint256 id = _release(10, 0.01 ether, 10, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidAmount.selector, 0));
        marketplace.quote(id, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SoldOut.selector, id, 11, 10));
        marketplace.quote(id, 11);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SoldOut.selector, id, type(uint256).max, 10));
        marketplace.quote(id, type(uint256).max);
    }

    function test_Quote_RampsPerUnit() public {
        uint256 id = _release(10, 0.01 ether, 10, 0);
        // Unit i costs 0.01 + 0.001 * i with the default +100% ramp.
        assertEq(marketplace.priceOf(id), 0.01 ether);
        assertEq(marketplace.quote(id, 2), 0.021 ether);
        assertEq(marketplace.quote(id, 10), 0.145 ether);

        _buy(buyer, id, 4);
        assertEq(marketplace.priceOf(id), 0.014 ether);
        assertEq(marketplace.quote(id, 6), 0.099 ether);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SoldOut.selector, id, 7, 6));
        marketplace.quote(id, 7);
    }

    function test_Quote_DroughtDiscountsFirstUnitOnly() public {
        uint256 id = _release(10, 0.01 ether, 10, 0);
        vm.warp(block.timestamp + 3 days + 1 hours); // three whole intervals: 15% off
        assertEq(marketplace.priceOf(id), 0.0085 ether);
        assertEq(marketplace.quote(id, 2), 0.0085 ether + 0.011 ether);
    }

    function test_Quote_PartialIntervalGivesNoDiscount() public {
        uint256 id = _release(10, 0.01 ether, 10, 0);
        vm.warp(block.timestamp + 1 days - 1);
        assertEq(marketplace.priceOf(id), 0.01 ether);
    }

    function test_Quote_DiscountIsCapped() public {
        uint256 id = _release(10, 0.01 ether, 10, 0);
        vm.warp(block.timestamp + 365 days);
        assertEq(marketplace.priceOf(id), 0.005 ether);
    }

    function test_Quote_ExtremeInputsDoNotOverflow() public {
        vm.prank(admin);
        marketplace.setPricingParams(20_000, 1 hours, 5_000, 5_000);
        uint256 id = _release(1e9, type(uint128).max, 1, 0);
        uint256 total = marketplace.quote(id, 1e9);
        assertGt(total, uint256(type(uint128).max) * 1e9);
        vm.warp(block.timestamp + 3650 days);
        assertGt(marketplace.quote(id, 1e9), uint256(type(uint128).max) * (1e9 - 1));
    }

    function testFuzz_QuoteMatchesPerUnitLoop(
        uint256 base,
        uint256 supply,
        uint256 minted,
        uint256 amount,
        uint256 k,
        uint256 interval,
        uint256 maxDiscount,
        uint256 step,
        uint256 elapsed
    ) public {
        base = bound(base, 1, 100 ether);
        supply = bound(supply, 1, 1e9);
        minted = bound(minted, 0, supply - 1);
        amount = bound(amount, 1, supply - minted < 200 ? supply - minted : 200);
        k = bound(k, 0, 20_000);
        interval = bound(interval, 1 hours, 30 days);
        maxDiscount = bound(maxDiscount, 0, 5_000);
        step = bound(step, 0, maxDiscount);
        elapsed = bound(elapsed, 0, 400 days);

        uint256 id = _setUpQuote(base, supply, minted, k, interval, step, maxDiscount, elapsed);
        uint256 discount = elapsed / interval * step;
        if (discount > maxDiscount) discount = maxDiscount;

        uint256 quoted = marketplace.quote(id, amount);
        uint256 naive = _naiveQuote(base, k, supply, minted, amount, discount);
        // One final floor instead of one per unit: at most amount - 1 wei above the loop.
        assertGe(quoted, naive);
        assertLe(quoted - naive, amount - 1);
    }

    function testFuzz_QuoteNeverOverflows(
        uint256 base,
        uint256 supply,
        uint256 minted,
        uint256 amount,
        uint256 k,
        uint256 interval,
        uint256 maxDiscount,
        uint256 step,
        uint256 elapsed
    ) public {
        base = bound(base, 1, 100 ether);
        supply = bound(supply, 1, 1e9);
        minted = bound(minted, 0, supply - 1);
        amount = bound(amount, 1, supply - minted);
        k = bound(k, 0, 20_000);
        interval = bound(interval, 1 hours, 365 days);
        maxDiscount = bound(maxDiscount, 0, 5_000);
        step = bound(step, 0, maxDiscount);
        elapsed = bound(elapsed, 0, 100 * 365 days);

        uint256 id = _setUpQuote(base, supply, minted, k, interval, step, maxDiscount, elapsed);
        uint256 quoted = marketplace.quote(id, amount);
        assertLe(quoted, amount * base * (BPS + k) / BPS);
        assertGe(quoted, (amount - 1) * base);
    }

    function _setUpQuote(
        uint256 base,
        uint256 supply,
        uint256 minted,
        uint256 k,
        uint256 interval,
        uint256 step,
        uint256 maxDiscount,
        uint256 elapsed
    ) internal returns (uint256 id) {
        id = _release(supply, SafeCast.toUint128(base), 1, 0);
        if (minted > 0) {
            vm.prank(address(marketplace));
            collection.mint(stranger, id, minted);
        }
        vm.prank(admin);
        marketplace.setPricingParams(
            SafeCast.toUint16(k), SafeCast.toUint32(interval), SafeCast.toUint16(step), SafeCast.toUint16(maxDiscount)
        );
        vm.warp(block.timestamp + elapsed);
    }

    // ---------------------------------------------------------------- buy

    function test_Buy_MintsChargesAndRefunds() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        uint256 total = marketplace.quote(id, 3);
        uint256 before = buyer.balance;

        vm.warp(block.timestamp + 10);
        vm.expectEmit(address(marketplace));
        emit Marketplace.Purchased(buyer, id, 3, total);
        vm.prank(buyer);
        marketplace.buy{value: total + 1 ether}(id, 3, total, block.timestamp);

        assertEq(collection.balanceOf(buyer, id), 3);
        assertEq(collection.totalSupply(id), 3);
        assertEq(buyer.balance, before - total);
        assertEq(address(marketplace).balance, total);
        assertEq(marketplace.purchased(id, buyer), 3);
        assertEq(marketplace.sales(id).lastPurchaseAt, block.timestamp);
    }

    function test_Buy_ResetsDroughtDiscount() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.warp(block.timestamp + 10 days);
        assertEq(_buy(buyer, id, 1), 0.005 ether);
        assertEq(marketplace.priceOf(id), 0.011 ether);
    }

    function test_Buy_RevertsAfterDeadline() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.Expired.selector, block.timestamp - 1));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, 1 ether, block.timestamp - 1);
    }

    function test_Buy_RevertsWithoutSale() public {
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleNotFound.selector, 9));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(9, 1, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsWhenSaleClosed() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.prank(admin);
        marketplace.setSaleOpen(id, false);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleClosed.selector, id));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsWhenSkillInactive() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.prank(admin);
        registry.setActive(id, false);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SkillInactive.selector, id));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsOnInvalidAmount() public {
        uint256 id = _release(10, 0.01 ether, 2, 0);
        vm.startPrank(buyer);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidAmount.selector, 0));
        marketplace.buy{value: 1 ether}(id, 0, 1 ether, block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidAmount.selector, 3));
        marketplace.buy{value: 1 ether}(id, 3, 1 ether, block.timestamp);
        vm.stopPrank();
    }

    function test_Buy_EnforcesWalletLimit() public {
        uint256 id = _release(10, 0.01 ether, 5, 3);
        _buy(buyer, id, 2);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.WalletLimitExceeded.selector, id, 2, 1));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 2, 1 ether, block.timestamp);
        _buy(buyer, id, 1);
        _buy(stranger, id, 3); // the cap is per wallet

        // A cap lowered below what a wallet already holds leaves zero remaining.
        vm.prank(admin);
        marketplace.setSaleLimits(id, 5, 1);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.WalletLimitExceeded.selector, id, 1, 0));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsWhenSoldOut() public {
        uint256 id = _release(3, 0.01 ether, 5, 0);
        _buy(buyer, id, 2);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SoldOut.selector, id, 2, 1));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 2, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsAboveMaxTotal() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        uint256 total = marketplace.quote(id, 2);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.PriceAboveMax.selector, total, total - 1));
        vm.prank(buyer);
        marketplace.buy{value: total}(id, 2, total - 1, block.timestamp);
    }

    function test_Buy_SlippageBoundCatchesAPriceMove() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        uint256 quoted = marketplace.quote(id, 1);
        _buy(stranger, id, 1); // lands first and moves the ramp
        vm.expectRevert(abi.encodeWithSelector(Marketplace.PriceAboveMax.selector, 0.011 ether, quoted));
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, quoted, block.timestamp);
    }

    function test_Buy_RevertsOnInsufficientPayment() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InsufficientPayment.selector, 0.01 ether, 0.01 ether - 1));
        vm.prank(buyer);
        marketplace.buy{value: 0.01 ether - 1}(id, 1, 1 ether, block.timestamp);
    }

    function test_Buy_RevertsWhenRefundFails() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        NoEtherReceiver receiver = new NoEtherReceiver();
        vm.deal(address(receiver), 1 ether);
        vm.expectRevert(Marketplace.RefundFailed.selector);
        vm.prank(address(receiver));
        receiver.buy{value: 0.02 ether}(marketplace, id, 1);

        // Exact payment needs no refund and succeeds.
        vm.prank(address(receiver));
        receiver.buy{value: 0.01 ether}(marketplace, id, 1);
        assertEq(collection.balanceOf(address(receiver), id), 1);
    }

    function test_Buy_RevertsWhenPaused() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.prank(admin);
        marketplace.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        vm.prank(buyer);
        marketplace.buy{value: 1 ether}(id, 1, 1 ether, block.timestamp);

        vm.prank(admin);
        marketplace.unpause();
        _buy(buyer, id, 1);
    }

    function test_Buy_RejectsReentrancy() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        ReentrantBuyer attacker = new ReentrantBuyer(marketplace, id);
        vm.deal(address(attacker), 1 ether);

        attacker.attack{value: 0.01 ether}(0.01 ether);

        assertEq(attacker.reentryError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(collection.balanceOf(address(attacker), id), 1);
        assertEq(collection.totalSupply(id), 1);
    }

    /// @dev v1 priced a bulk buy at one unit price with the discount on every unit
    /// (8 Nullify for 0.048 ETH live). v2 charges the ramp per unit.
    function test_Regression_BulkBuyCostsTheSameAsSingles() public {
        uint256 id = _release(10, 0.01 ether, 10, 0);
        vm.warp(block.timestamp + 30 days); // maximum drought discount

        uint256 snapshot = vm.snapshotState();
        uint256 bulk = _buy(buyer, id, 10);
        vm.revertToState(snapshot);

        uint256 singles;
        for (uint256 i = 0; i < 10; ++i) {
            singles += _buy(buyer, id, 1);
        }
        assertEq(bulk, singles);
        // 0.145 ETH ramp minus half of the first 0.01 ETH unit.
        assertEq(bulk, 0.14 ether);
    }

    // ---------------------------------------------------------------- vouchers

    function test_Redeem_MintsWithoutTouchingSaleState() public {
        uint256 id = _release(10, 0.01 ether, 5, 1);
        vm.warp(block.timestamp + 2 days);
        Marketplace.Voucher memory v = _voucher(buyer, id, 3, 42);
        bytes memory sig = _sign(v, signerPk);
        uint64 lastPurchaseAt = marketplace.sales(id).lastPurchaseAt;

        vm.expectEmit(address(marketplace));
        emit Marketplace.VoucherRedeemed(buyer, id, 3, 42, signer);
        vm.prank(stranger); // a relayer submits; the items still go to `to`
        marketplace.redeem(v, sig);

        assertEq(collection.balanceOf(buyer, id), 3);
        assertTrue(marketplace.nonceUsed(42));
        assertEq(marketplace.sales(id).lastPurchaseAt, lastPurchaseAt);
        assertEq(marketplace.purchased(id, buyer), 0);
        assertEq(address(marketplace).balance, 0);
        assertEq(marketplace.voucherDigest(v), _digest(v));
    }

    function test_Redeem_VoucherOnlySoulboundSkin() public {
        vm.prank(admin);
        uint256 id = factory.createSkill(_skinDef(), 100, true, 0, 0, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        marketplace.redeem(v, _sign(v, signerPk));
        assertEq(collection.balanceOf(buyer, id), 1);

        vm.expectRevert(abi.encodeWithSelector(SkillCollection.SoulboundTransfer.selector, id));
        vm.prank(buyer);
        collection.safeTransferFrom(buyer, stranger, id, 1, "");
    }

    function test_Redeem_RevertsOnReplayedNonce() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 7);
        bytes memory sig = _sign(v, signerPk);
        marketplace.redeem(v, sig);

        vm.expectRevert(abi.encodeWithSelector(Marketplace.NonceUsed.selector, 7));
        marketplace.redeem(v, sig);

        // The nonce is global: a different voucher reusing it fails too.
        Marketplace.Voucher memory other = _voucher(stranger, id, 2, 7);
        bytes memory otherSig = _sign(other, signerPk);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.NonceUsed.selector, 7));
        marketplace.redeem(other, otherSig);
    }

    function test_Redeem_RevertsWhenExpired() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, signerPk);
        vm.warp(v.deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.Expired.selector, v.deadline));
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RevertsOnWrongSigner() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        (address forger, uint256 forgerPk) = makeAddrAndKey("forger");
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, forgerPk);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidSigner.selector, forger));
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RevertsOnTamperedVoucher() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, signerPk);
        v.amount = 5;
        vm.expectPartialRevert(Marketplace.InvalidSigner.selector);
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RevertsOnMalformedSignature() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureLength.selector, 3));
        marketplace.redeem(v, hex"010203");
    }

    function test_Redeem_RevertsAfterSignerRoleRevoked() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, signerPk);
        bytes32 role = marketplace.VOUCHER_SIGNER_ROLE();
        vm.prank(admin);
        marketplace.revokeRole(role, signer);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidSigner.selector, signer));
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RevertsWhenSkillInactive() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        vm.prank(admin);
        registry.setActive(id, false);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, signerPk);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SkillInactive.selector, id));
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RevertsOnZeroAmount() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 0, 1);
        bytes memory sig = _sign(v, signerPk);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.InvalidAmount.selector, 0));
        marketplace.redeem(v, sig);
    }

    function test_Redeem_RespectsCollectionCap() public {
        uint256 id = _release(3, 0.01 ether, 5, 0);
        _buy(stranger, id, 2);
        Marketplace.Voucher memory v = _voucher(buyer, id, 2, 1);
        bytes memory sig = _sign(v, signerPk);
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.ExceedsMaxSupply.selector, id, 2, 1));
        marketplace.redeem(v, sig);
        assertFalse(marketplace.nonceUsed(1));
    }

    function test_Redeem_RevertsWhenPaused() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 1);
        bytes memory sig = _sign(v, signerPk);
        vm.prank(admin);
        marketplace.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        marketplace.redeem(v, sig);
    }

    // ---------------------------------------------------------------- withdraw

    function test_Withdraw_SendsBalanceToTreasury() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        uint256 paid = _buy(buyer, id, 3);

        vm.expectEmit(address(marketplace));
        emit Marketplace.Withdrawn(treasury, paid);
        vm.prank(stranger);
        marketplace.withdraw();
        assertEq(treasury.balance, paid);
        assertEq(address(marketplace).balance, 0);
    }

    function test_Withdraw_RevertsWhenTreasuryRejects() public {
        uint256 id = _release(10, 0.01 ether, 5, 0);
        _buy(buyer, id, 1);
        address rejecting = address(new NoEtherReceiver());
        vm.prank(admin);
        marketplace.setTreasury(rejecting);
        vm.expectRevert(Marketplace.WithdrawFailed.selector);
        marketplace.withdraw();
    }

    // ---------------------------------------------------------------- upgrades

    function test_Upgrade_PreservesState() public {
        uint256 id = _release(10, 0.01 ether, 5, 4);
        uint256 paid = _buy(buyer, id, 2);
        Marketplace.Voucher memory v = _voucher(buyer, id, 1, 9);
        marketplace.redeem(v, _sign(v, signerPk));
        vm.prank(admin);
        marketplace.setPricingParams(15_000, 2 days, 300, 3_000);

        MarketplaceV2Mock next = new MarketplaceV2Mock();
        vm.prank(admin);
        marketplace.upgradeToAndCall(address(next), "");

        assertEq(MarketplaceV2Mock(payable(address(marketplace))).version(), 2);
        assertEq(marketplace.treasury(), treasury);
        assertEq(address(marketplace.registry()), address(registry));
        assertEq(address(marketplace.collection()), address(collection));
        assertEq(marketplace.sales(id).basePrice, 0.01 ether);
        assertEq(marketplace.sales(id).maxPerWallet, 4);
        assertEq(marketplace.purchased(id, buyer), 2);
        assertTrue(marketplace.nonceUsed(9));
        assertEq(marketplace.pricingParams().scarcityBps, 15_000);
        assertEq(address(marketplace).balance, paid);
        assertTrue(marketplace.hasRole(marketplace.VOUCHER_SIGNER_ROLE(), signer));
        assertEq(marketplace.defaultAdmin(), admin);
        // The EIP-712 domain survives, so signed vouchers stay valid.
        assertEq(marketplace.voucherDigest(v), _digest(v));
        _buy(buyer, id, 1);
    }

    function test_Upgrade_RevertsWithoutAdmin() public {
        MarketplaceV2Mock next = new MarketplaceV2Mock();
        vm.expectRevert(_adminErr(stranger));
        vm.prank(stranger);
        marketplace.upgradeToAndCall(address(next), "");
    }
}
