// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {SkillCollection} from "../src/SkillCollection.sol";
import {Marketplace} from "../src/Marketplace.sol";
import {SkillFactory} from "../src/SkillFactory.sol";

/// @notice Deploys the full stack with production role wiring for every suite.
abstract contract BaseTest is Test {
    uint48 internal constant ADMIN_DELAY = 3 days;
    string internal constant URI = "https://api.thebingofi.xyz/metadata/{id}.json";

    address internal admin = makeAddr("admin");
    address internal treasury = makeAddr("treasury");
    address internal buyer = makeAddr("buyer");
    address internal stranger = makeAddr("stranger");
    address internal signer;
    uint256 internal signerPk;

    SkillRegistry internal registry;
    SkillCollection internal collection;
    Marketplace internal marketplace;
    SkillFactory internal factory;
    address internal registryImpl;
    address internal marketplaceImpl;

    function setUp() public virtual {
        (signer, signerPk) = makeAddrAndKey("voucherSigner");
        vm.warp(1_800_000_000);

        vm.startPrank(admin);
        registryImpl = address(new SkillRegistry());
        registry = SkillRegistry(
            address(new ERC1967Proxy(registryImpl, abi.encodeCall(SkillRegistry.initialize, (admin, ADMIN_DELAY))))
        );
        collection = new SkillCollection(URI, admin, ADMIN_DELAY, treasury);
        marketplaceImpl = address(new Marketplace());
        marketplace = Marketplace(
            address(
                new ERC1967Proxy(
                    marketplaceImpl,
                    abi.encodeCall(Marketplace.initialize, (admin, ADMIN_DELAY, treasury, registry, collection))
                )
            )
        );
        factory = new SkillFactory(admin, ADMIN_DELAY, registry, collection, marketplace);

        collection.grantRole(collection.MINTER_ROLE(), address(marketplace));
        collection.grantRole(collection.CONFIGURATOR_ROLE(), address(factory));
        registry.grantRole(registry.REGISTRAR_ROLE(), address(factory));
        marketplace.grantRole(marketplace.SALES_ROLE(), address(factory));
        marketplace.grantRole(marketplace.VOUCHER_SIGNER_ROLE(), signer);
        factory.grantRole(factory.CREATOR_ROLE(), admin);
        vm.stopPrank();

        vm.deal(buyer, 1000 ether);
        vm.deal(stranger, 1000 ether);
    }

    function _skillDef(bytes32 effectType) internal pure returns (SkillRegistry.SkillDef memory) {
        return SkillRegistry.SkillDef({
            effectType: effectType, kind: 0, charges: 1, maxPerLoadout: 1, rarity: 1, active: true
        });
    }

    function _skinDef() internal pure returns (SkillRegistry.SkillDef memory) {
        return SkillRegistry.SkillDef({effectType: 0, kind: 1, charges: 0, maxPerLoadout: 0, rarity: 2, active: true});
    }

    /// @dev Releases a priced, non-soulbound skill through the Factory.
    function _release(uint256 maxSupply, uint128 basePrice, uint32 maxPerTx, uint32 maxPerWallet)
        internal
        returns (uint256 id)
    {
        vm.prank(admin);
        id = factory.createSkill(_skillDef("WILD_DAUB"), maxSupply, false, basePrice, maxPerTx, maxPerWallet);
    }

    /// @dev Buys at the exact quote.
    function _buy(address who, uint256 id, uint256 amount) internal returns (uint256 total) {
        total = marketplace.quote(id, amount);
        vm.prank(who);
        marketplace.buy{value: total}(id, amount, total, block.timestamp);
    }

    function _voucher(address to, uint256 id, uint256 amount, uint256 nonce)
        internal
        view
        returns (Marketplace.Voucher memory)
    {
        return Marketplace.Voucher({to: to, id: id, amount: amount, nonce: nonce, deadline: block.timestamp + 1 hours});
    }

    /// @dev EIP-712 digest built independently of the contract.
    function _digest(Marketplace.Voucher memory v) internal view returns (bytes32) {
        bytes32 domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("TheBingoFi Marketplace"),
                keccak256("1"),
                block.chainid,
                address(marketplace)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Voucher(address to,uint256 id,uint256 amount,uint256 nonce,uint256 deadline)"),
                v.to,
                v.id,
                v.amount,
                v.nonce,
                v.deadline
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
    }

    function _sign(Marketplace.Voucher memory v, uint256 pk) internal view returns (bytes memory) {
        (uint8 vSig, bytes32 r, bytes32 s) = vm.sign(pk, _digest(v));
        return abi.encodePacked(r, s, vSig);
    }
}
