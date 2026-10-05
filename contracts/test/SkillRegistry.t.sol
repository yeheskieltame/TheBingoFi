// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {BaseTest} from "./BaseTest.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {SkillRegistryV2Mock} from "./mocks/UpgradeMocks.sol";

contract SkillRegistryTest is BaseTest {
    bytes32 internal constant TELEPORT = "TELEPORT";
    address internal registrar = makeAddr("registrar");

    function setUp() public override {
        super.setUp();
        bytes32 role = registry.REGISTRAR_ROLE();
        vm.prank(admin);
        registry.grantRole(role, registrar);
    }

    function _register(SkillRegistry.SkillDef memory def) internal returns (uint256) {
        vm.prank(registrar);
        return registry.register(def);
    }

    function _assertDef(SkillRegistry.SkillDef memory a, SkillRegistry.SkillDef memory b) internal pure {
        assertEq(a.effectType, b.effectType);
        assertEq(a.kind, b.kind);
        assertEq(a.charges, b.charges);
        assertEq(a.maxPerLoadout, b.maxPerLoadout);
        assertEq(a.rarity, b.rarity);
        assertEq(a.active, b.active);
    }

    // ---------------------------------------------------------------- initialize

    function test_Initialize() public view {
        assertEq(registry.defaultAdmin(), admin);
        assertEq(registry.defaultAdminDelay(), ADMIN_DELAY);
        assertEq(registry.nextSkillId(), 1);
        assertTrue(registry.isEffectTypeAllowed("WILD_DAUB"));
        assertTrue(registry.isEffectTypeAllowed("DOUBLE_CALL"));
        assertTrue(registry.isEffectTypeAllowed("GHOST_CALL"));
        assertTrue(registry.isEffectTypeAllowed("CELL_SWAP"));
        assertTrue(registry.isEffectTypeAllowed("NULLIFY"));
        assertFalse(registry.isEffectTypeAllowed(TELEPORT));
    }

    function test_Initialize_CannotRunTwice() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        registry.initialize(stranger, 0);
    }

    function test_Initialize_DisabledOnImplementation() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        SkillRegistry(registryImpl).initialize(stranger, 0);
    }

    function test_StorageLocation_MatchesErc7201() public view {
        bytes32 slot =
            keccak256(abi.encode(uint256(keccak256("thebingofi.storage.SkillRegistry")) - 1)) & ~bytes32(uint256(0xff));
        // nextSkillId is the first field of the namespaced struct.
        assertEq(uint256(vm.load(address(registry), slot)), 1);
    }

    // ---------------------------------------------------------------- register

    function test_Register_AssignsIncrementingIdsAndEmitsDef() public {
        SkillRegistry.SkillDef memory def = _skillDef("NULLIFY");
        vm.expectEmit(address(registry));
        emit SkillRegistry.SkillRegistered(1, def);
        assertEq(_register(def), 1);
        assertEq(_register(_skinDef()), 2);
        assertEq(registry.nextSkillId(), 3);
        _assertDef(registry.getSkill(1), def);
        _assertDef(registry.getSkill(2), _skinDef());
    }

    function test_Register_RevertsWithoutRole() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, registry.REGISTRAR_ROLE()
            )
        );
        vm.prank(stranger);
        registry.register(_skillDef("WILD_DAUB"));
    }

    function test_Register_RevertsOnUnknownEffectType() public {
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.EffectTypeNotAllowed.selector, TELEPORT));
        _register(_skillDef(TELEPORT));
    }

    function test_Register_RevertsOnZeroEffectTypeSkill() public {
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.EffectTypeNotAllowed.selector, bytes32(0)));
        _register(_skillDef(0));
    }

    function test_Register_RevertsOnSkillWithoutCharges() public {
        SkillRegistry.SkillDef memory def = _skillDef("WILD_DAUB");
        def.charges = 0;
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        _register(def);
    }

    function test_Register_RevertsOnSkillWithoutLoadoutSlot() public {
        SkillRegistry.SkillDef memory def = _skillDef("WILD_DAUB");
        def.maxPerLoadout = 0;
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        _register(def);
    }

    function test_Register_RevertsOnSkinWithEffectType() public {
        SkillRegistry.SkillDef memory def = _skinDef();
        def.effectType = "WILD_DAUB";
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        _register(def);
    }

    function test_Register_RevertsOnSkinWithCharges() public {
        SkillRegistry.SkillDef memory def = _skinDef();
        def.charges = 1;
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        _register(def);
    }

    function test_Register_RevertsOnSkinWithLoadoutSlot() public {
        SkillRegistry.SkillDef memory def = _skinDef();
        def.maxPerLoadout = 1;
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        _register(def);
    }

    function test_Register_RevertsOnInvalidKind() public {
        SkillRegistry.SkillDef memory def = _skinDef();
        def.kind = 2;
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.InvalidKind.selector, 2));
        _register(def);
    }

    // ---------------------------------------------------------------- update + active

    function test_UpdateSkill_ReplacesAndEmits() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        SkillRegistry.SkillDef memory def = _skillDef("GHOST_CALL");
        def.charges = 2;
        def.maxPerLoadout = 2;
        def.rarity = 4;
        def.active = false;

        vm.expectEmit(address(registry));
        emit SkillRegistry.SkillUpdated(id, def);
        vm.prank(admin);
        registry.updateSkill(id, def);
        _assertDef(registry.getSkill(id), def);
    }

    function test_UpdateSkill_RevertsWithoutAdmin() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, registrar, registry.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(registrar);
        registry.updateSkill(id, _skillDef("NULLIFY"));
    }

    function test_UpdateSkill_RevertsOnUnknownId() public {
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.SkillNotFound.selector, 1));
        vm.prank(admin);
        registry.updateSkill(1, _skillDef("WILD_DAUB"));
    }

    function test_UpdateSkill_Validates() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        SkillRegistry.SkillDef memory def = _skillDef("WILD_DAUB");
        def.charges = 0;
        vm.expectRevert(SkillRegistry.InvalidSkillDef.selector);
        vm.prank(admin);
        registry.updateSkill(id, def);
    }

    function test_UpdateSkill_RevertsOnKindChange() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.KindChanged.selector, id));
        vm.prank(admin);
        registry.updateSkill(id, _skinDef());
    }

    function test_SetActive_TogglesAndEmits() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        assertTrue(registry.isActive(id));

        vm.expectEmit(address(registry));
        emit SkillRegistry.SkillActiveSet(id, false);
        vm.prank(admin);
        registry.setActive(id, false);
        assertFalse(registry.isActive(id));
        assertFalse(registry.getSkill(id).active);
    }

    function test_SetActive_RevertsOnUnknownId() public {
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.SkillNotFound.selector, 5));
        vm.prank(admin);
        registry.setActive(5, true);
    }

    function test_SetActive_RevertsWithoutAdmin() public {
        uint256 id = _register(_skillDef("WILD_DAUB"));
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, registry.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(stranger);
        registry.setActive(id, false);
    }

    // ---------------------------------------------------------------- effect allowlist

    function test_SetEffectTypeAllowed_GatesRegistration() public {
        vm.expectEmit(address(registry));
        emit SkillRegistry.EffectTypeAllowed(TELEPORT, true);
        vm.prank(admin);
        registry.setEffectTypeAllowed(TELEPORT, true);
        _register(_skillDef(TELEPORT));

        vm.prank(admin);
        registry.setEffectTypeAllowed(TELEPORT, false);
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.EffectTypeNotAllowed.selector, TELEPORT));
        _register(_skillDef(TELEPORT));
    }

    function test_SetEffectTypeAllowed_RevertsOnZero() public {
        vm.expectRevert(SkillRegistry.ZeroEffectType.selector);
        vm.prank(admin);
        registry.setEffectTypeAllowed(0, true);
    }

    function test_SetEffectTypeAllowed_RevertsWithoutAdmin() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, registry.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(stranger);
        registry.setEffectTypeAllowed(TELEPORT, true);
    }

    // ---------------------------------------------------------------- views

    function test_Exists() public {
        assertFalse(registry.exists(0));
        assertFalse(registry.exists(1));
        _register(_skillDef("WILD_DAUB"));
        assertTrue(registry.exists(1));
        assertFalse(registry.exists(2));
        assertFalse(registry.isActive(0));
        assertFalse(registry.isActive(2));
    }

    function test_GetSkill_RevertsOnUnknownId() public {
        vm.expectRevert(abi.encodeWithSelector(SkillRegistry.SkillNotFound.selector, 0));
        registry.getSkill(0);
    }

    // ---------------------------------------------------------------- upgrades

    function test_Upgrade_PreservesState() public {
        uint256 id = _register(_skillDef("NULLIFY"));
        SkillRegistryV2Mock next = new SkillRegistryV2Mock();

        vm.prank(admin);
        registry.upgradeToAndCall(address(next), "");

        assertEq(SkillRegistryV2Mock(address(registry)).version(), 2);
        assertEq(address(uint160(uint256(vm.load(address(registry), ERC1967Utils.IMPLEMENTATION_SLOT)))), address(next));
        assertEq(registry.nextSkillId(), 2);
        _assertDef(registry.getSkill(id), _skillDef("NULLIFY"));
        assertTrue(registry.hasRole(registry.REGISTRAR_ROLE(), registrar));
        assertEq(registry.defaultAdmin(), admin);
        assertTrue(registry.isEffectTypeAllowed("CELL_SWAP"));
    }

    function test_Upgrade_RevertsWithoutAdmin() public {
        SkillRegistryV2Mock next = new SkillRegistryV2Mock();
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, registry.DEFAULT_ADMIN_ROLE()
            )
        );
        vm.prank(stranger);
        registry.upgradeToAndCall(address(next), "");
    }
}
