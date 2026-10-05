// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {
    IAccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/IAccessControlDefaultAdminRules.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {IERC1155MetadataURI} from "@openzeppelin/contracts/token/ERC1155/extensions/IERC1155MetadataURI.sol";
import {IERC2981} from "@openzeppelin/contracts/interfaces/IERC2981.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {BaseTest} from "./BaseTest.sol";
import {SkillCollection} from "../src/SkillCollection.sol";

contract SkillCollectionTest is BaseTest {
    address internal minter = makeAddr("minter");
    address internal configurator = makeAddr("configurator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant ID = 7;
    uint256 internal constant SOULBOUND_ID = 8;

    function setUp() public override {
        super.setUp();
        vm.startPrank(admin);
        collection.grantRole(collection.MINTER_ROLE(), minter);
        collection.grantRole(collection.CONFIGURATOR_ROLE(), configurator);
        vm.stopPrank();

        vm.startPrank(configurator);
        collection.configure(ID, 10, false, 0);
        collection.configure(SOULBOUND_ID, 10, true, 1);
        vm.stopPrank();
    }

    function _mint(address to, uint256 id, uint256 amount) internal {
        vm.prank(minter);
        collection.mint(to, id, amount);
    }

    // ---------------------------------------------------------------- constructor

    function test_Constructor() public view {
        assertEq(collection.uri(1), URI);
        assertEq(collection.defaultAdmin(), admin);
        assertEq(collection.defaultAdminDelay(), ADMIN_DELAY);
        (address receiver, uint256 royalty) = collection.royaltyInfo(1, 10_000);
        assertEq(receiver, treasury);
        assertEq(royalty, 500);
        assertFalse(collection.paused());
    }

    function test_Constructor_EmitsRoyaltyEvent() public {
        vm.expectEmit();
        emit SkillCollection.DefaultRoyaltyUpdated(treasury, 500);
        new SkillCollection(URI, admin, ADMIN_DELAY, treasury);
    }

    // ---------------------------------------------------------------- configure

    function test_Configure_StoresAndEmits() public {
        vm.expectEmit(address(collection));
        emit SkillCollection.TokenConfigured(42, 1e9, true, 1);
        vm.prank(configurator);
        collection.configure(42, 1e9, true, 1);

        assertTrue(collection.configured(42));
        assertEq(collection.maxSupply(42), 1e9);
        assertTrue(collection.soulbound(42));
        assertEq(collection.kind(42), 1);
    }

    function test_Configure_UnconfiguredDefaults() public view {
        assertFalse(collection.configured(99));
        assertEq(collection.maxSupply(99), 0);
        assertFalse(collection.soulbound(99));
        assertEq(collection.kind(99), 0);
    }

    function test_Configure_RevertsWithoutRole() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, collection.CONFIGURATOR_ROLE()
            )
        );
        vm.prank(stranger);
        collection.configure(42, 1, false, 0);
    }

    function test_Configure_RevertsWhenAlreadyConfigured() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.AlreadyConfigured.selector, ID));
        vm.prank(configurator);
        collection.configure(ID, 5, true, 1);
    }

    function test_Configure_RevertsOnZeroMaxSupply() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.InvalidMaxSupply.selector, 0));
        vm.prank(configurator);
        collection.configure(42, 0, false, 0);
    }

    function test_Configure_RevertsAboveSupplyLimit() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.InvalidMaxSupply.selector, 1e9 + 1));
        vm.prank(configurator);
        collection.configure(42, 1e9 + 1, false, 0);
    }

    function test_Configure_RevertsOnInvalidKind() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.InvalidKind.selector, 2));
        vm.prank(configurator);
        collection.configure(42, 1, false, 2);
    }

    // ---------------------------------------------------------------- mint

    function test_Mint_UpToCap() public {
        _mint(alice, ID, 4);
        _mint(bob, ID, 6);
        assertEq(collection.totalSupply(ID), 10);
        assertEq(collection.balanceOf(alice, ID), 4);

        vm.expectRevert(abi.encodeWithSelector(SkillCollection.ExceedsMaxSupply.selector, ID, 1, 0));
        _mint(alice, ID, 1);
    }

    function test_Mint_RevertsAboveRemaining() public {
        _mint(alice, ID, 7);
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.ExceedsMaxSupply.selector, ID, 4, 3));
        _mint(alice, ID, 4);
    }

    function test_Mint_RevertsWithoutRole() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, collection.MINTER_ROLE()
            )
        );
        vm.prank(stranger);
        collection.mint(stranger, ID, 1);
    }

    function test_Mint_RevertsWhenNotConfigured() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.NotConfigured.selector, 99));
        _mint(alice, 99, 1);
    }

    function test_Burn_FreesSupply() public {
        _mint(alice, ID, 10);
        vm.prank(alice);
        collection.burn(alice, ID, 3);
        assertEq(collection.totalSupply(ID), 7);
        _mint(bob, ID, 3);
        assertEq(collection.totalSupply(ID), 10);
    }

    // ---------------------------------------------------------------- soulbound

    function test_Soulbound_SingleTransferReverts() public {
        _mint(alice, SOULBOUND_ID, 2);
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.SoulboundTransfer.selector, SOULBOUND_ID));
        vm.prank(alice);
        collection.safeTransferFrom(alice, bob, SOULBOUND_ID, 1, "");
    }

    function test_Soulbound_BatchTransferReverts() public {
        _mint(alice, ID, 2);
        _mint(alice, SOULBOUND_ID, 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = ID;
        ids[1] = SOULBOUND_ID;
        uint256[] memory values = new uint256[](2);
        values[0] = 1;
        values[1] = 1;

        vm.expectRevert(abi.encodeWithSelector(SkillCollection.SoulboundTransfer.selector, SOULBOUND_ID));
        vm.prank(alice);
        collection.safeBatchTransferFrom(alice, bob, ids, values, "");
    }

    function test_Soulbound_ApprovedOperatorCannotMove() public {
        _mint(alice, SOULBOUND_ID, 1);
        vm.prank(alice);
        collection.setApprovalForAll(bob, true);
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.SoulboundTransfer.selector, SOULBOUND_ID));
        vm.prank(bob);
        collection.safeTransferFrom(alice, bob, SOULBOUND_ID, 1, "");
    }

    function test_Soulbound_BurnAllowed() public {
        _mint(alice, SOULBOUND_ID, 3);
        vm.startPrank(alice);
        collection.burn(alice, SOULBOUND_ID, 1);
        uint256[] memory ids = new uint256[](1);
        ids[0] = SOULBOUND_ID;
        uint256[] memory values = new uint256[](1);
        values[0] = 2;
        collection.burnBatch(alice, ids, values);
        vm.stopPrank();
        assertEq(collection.balanceOf(alice, SOULBOUND_ID), 0);
        assertEq(collection.totalSupply(SOULBOUND_ID), 0);
    }

    function test_Transfer_NonSoulboundMoves() public {
        _mint(alice, ID, 3);
        vm.startPrank(alice);
        collection.safeTransferFrom(alice, bob, ID, 1, "");
        uint256[] memory ids = new uint256[](1);
        ids[0] = ID;
        uint256[] memory values = new uint256[](1);
        values[0] = 2;
        collection.safeBatchTransferFrom(alice, bob, ids, values, "");
        vm.stopPrank();
        assertEq(collection.balanceOf(bob, ID), 3);
        assertEq(collection.totalSupply(ID), 3);
    }

    // ---------------------------------------------------------------- pause

    function test_Pause_BlocksMintTransferAndBurn() public {
        _mint(alice, ID, 2);
        vm.prank(admin);
        collection.pause();
        assertTrue(collection.paused());

        vm.expectRevert(Pausable.EnforcedPause.selector);
        _mint(alice, ID, 1);

        vm.startPrank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        collection.safeTransferFrom(alice, bob, ID, 1, "");
        vm.expectRevert(Pausable.EnforcedPause.selector);
        collection.burn(alice, ID, 1);
        vm.stopPrank();

        vm.prank(admin);
        collection.unpause();
        _mint(alice, ID, 1);
        assertEq(collection.balanceOf(alice, ID), 3);
    }

    function test_Pause_OnlyAdmin() public {
        bytes memory err = abi.encodeWithSelector(
            IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, collection.DEFAULT_ADMIN_ROLE()
        );
        vm.startPrank(stranger);
        vm.expectRevert(err);
        collection.pause();
        vm.expectRevert(err);
        collection.unpause();
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- metadata + royalty

    function test_SetURI_EmitsBatchMetadataUpdate() public {
        vm.expectEmit(address(collection));
        emit IERC4906.BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(admin);
        collection.setURI("ipfs://new/{id}.json");
        assertEq(collection.uri(1), "ipfs://new/{id}.json");
    }

    function test_SetURI_OnlyAdmin() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, collection.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(stranger);
        collection.setURI("x");
    }

    function test_SetDefaultRoyalty_UpdatesAndEmits() public {
        vm.expectEmit(address(collection));
        emit SkillCollection.DefaultRoyaltyUpdated(alice, 1000);
        vm.prank(admin);
        collection.setDefaultRoyalty(alice, 1000);
        (address receiver, uint256 royalty) = collection.royaltyInfo(ID, 1 ether);
        assertEq(receiver, alice);
        assertEq(royalty, 0.1 ether);
    }

    function test_SetDefaultRoyalty_RevertsAboveCap() public {
        vm.expectRevert(abi.encodeWithSelector(SkillCollection.RoyaltyTooHigh.selector, 1001));
        vm.prank(admin);
        collection.setDefaultRoyalty(alice, 1001);
    }

    function test_SetDefaultRoyalty_RevertsOnZeroReceiver() public {
        vm.expectRevert(abi.encodeWithSelector(ERC2981.ERC2981InvalidDefaultRoyaltyReceiver.selector, address(0)));
        vm.prank(admin);
        collection.setDefaultRoyalty(address(0), 500);
    }

    function test_SetDefaultRoyalty_OnlyAdmin() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, collection.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(stranger);
        collection.setDefaultRoyalty(stranger, 100);
    }

    function test_SupportsInterface() public view {
        assertTrue(collection.supportsInterface(type(IERC1155).interfaceId));
        assertTrue(collection.supportsInterface(type(IERC1155MetadataURI).interfaceId));
        assertTrue(collection.supportsInterface(type(IERC2981).interfaceId));
        assertTrue(collection.supportsInterface(type(IAccessControl).interfaceId));
        assertTrue(collection.supportsInterface(type(IAccessControlDefaultAdminRules).interfaceId));
        assertTrue(collection.supportsInterface(type(IERC165).interfaceId));
        assertTrue(collection.supportsInterface(bytes4(0x49064906)));
        assertFalse(collection.supportsInterface(0xffffffff));
    }

    // ---------------------------------------------------------------- admin rules

    function test_AdminTransfer_IsTwoStepWithDelay() public {
        bytes32 adminRole = collection.DEFAULT_ADMIN_ROLE();
        vm.startPrank(admin);
        vm.expectRevert(IAccessControlDefaultAdminRules.AccessControlEnforcedDefaultAdminRules.selector);
        collection.grantRole(adminRole, alice);
        collection.beginDefaultAdminTransfer(alice);
        vm.stopPrank();

        uint48 schedule = uint48(block.timestamp) + ADMIN_DELAY;
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControlDefaultAdminRules.AccessControlEnforcedDefaultAdminDelay.selector, schedule
            )
        );
        vm.prank(alice);
        collection.acceptDefaultAdminTransfer();

        vm.warp(schedule + 1);
        vm.prank(alice);
        collection.acceptDefaultAdminTransfer();
        assertEq(collection.defaultAdmin(), alice);
        assertFalse(collection.hasRole(adminRole, admin));
    }
}
