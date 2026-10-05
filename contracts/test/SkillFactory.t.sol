// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {BaseTest} from "./BaseTest.sol";
import {SkillFactory} from "../src/SkillFactory.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {SkillCollection} from "../src/SkillCollection.sol";
import {Marketplace} from "../src/Marketplace.sol";

contract SkillFactoryTest is BaseTest {
    function test_Constructor() public view {
        assertEq(address(factory.registry()), address(registry));
        assertEq(address(factory.collection()), address(collection));
        assertEq(address(factory.marketplace()), address(marketplace));
        assertEq(factory.defaultAdmin(), admin);
        assertEq(factory.defaultAdminDelay(), ADMIN_DELAY);
    }

    function test_Constructor_RevertsOnZeroAddresses() public {
        vm.expectRevert(SkillFactory.ZeroAddress.selector);
        new SkillFactory(admin, ADMIN_DELAY, SkillRegistry(address(0)), collection, marketplace);
        vm.expectRevert(SkillFactory.ZeroAddress.selector);
        new SkillFactory(admin, ADMIN_DELAY, registry, SkillCollection(address(0)), marketplace);
        vm.expectRevert(SkillFactory.ZeroAddress.selector);
        new SkillFactory(admin, ADMIN_DELAY, registry, collection, Marketplace(payable(address(0))));
    }

    function test_CreateSkill_RegistersConfiguresAndLists() public {
        SkillRegistry.SkillDef memory def = _skillDef("CELL_SWAP");
        vm.expectEmit(address(factory));
        emit SkillFactory.SkillCreated(1, "CELL_SWAP", 0, 100, false, 0.002 ether);
        vm.prank(admin);
        uint256 id = factory.createSkill(def, 100, false, 0.002 ether, 2, 3);

        assertEq(id, 1);
        assertTrue(registry.exists(id));
        assertEq(registry.getSkill(id).effectType, "CELL_SWAP");
        assertTrue(collection.configured(id));
        assertEq(collection.maxSupply(id), 100);
        assertFalse(collection.soulbound(id));
        assertEq(collection.kind(id), 0);
        Marketplace.Sale memory sale = marketplace.sales(id);
        assertEq(sale.basePrice, 0.002 ether);
        assertEq(sale.maxPerTx, 2);
        assertEq(sale.maxPerWallet, 3);
        assertTrue(sale.open);
    }

    function test_CreateSkill_ZeroPriceIsVoucherOnly() public {
        vm.prank(admin);
        uint256 id = factory.createSkill(_skinDef(), 50, true, 0, 0, 0);

        assertEq(collection.kind(id), 1);
        assertTrue(collection.soulbound(id));
        assertEq(marketplace.sales(id).basePrice, 0);
        vm.expectRevert(abi.encodeWithSelector(Marketplace.SaleNotFound.selector, id));
        marketplace.priceOf(id);
    }

    function test_CreateSkill_RevertsWithoutRole() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, factory.CREATOR_ROLE()
            )
        );
        vm.prank(stranger);
        factory.createSkill(_skillDef("WILD_DAUB"), 10, false, 1, 1, 0);
    }

    function test_CreateSkill_IsAtomic() public {
        // An invalid supply reverts the registration too.
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.InvalidMaxSupply.selector, 0));
        vm.prank(admin);
        factory.createSkill(_skillDef("WILD_DAUB"), 0, false, 1, 1, 0);
        assertEq(registry.nextSkillId(), 1);

        // So does an invalid sale.
        vm.expectRevert(Marketplace.InvalidLimits.selector);
        vm.prank(admin);
        factory.createSkill(_skillDef("WILD_DAUB"), 10, false, 1, 0, 0);
        assertEq(registry.nextSkillId(), 1);
        assertFalse(collection.configured(1));
    }
}
