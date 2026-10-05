// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";
import {
    AccessControlDefaultAdminRulesUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/extensions/AccessControlDefaultAdminRulesUpgradeable.sol";

/// @title SkillRegistry
/// @notice On-chain catalog of skill and skin definitions. effectType is only an identifier
/// the game server maps to logic; nothing here executes gameplay. UUPS proxy.
contract SkillRegistry is Initializable, AccessControlDefaultAdminRulesUpgradeable, UUPSUpgradeable {
    /// @notice Registers new definitions (held by the SkillFactory).
    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");

    uint8 public constant KIND_SKILL = 0;
    uint8 public constant KIND_SKIN = 1;

    struct SkillDef {
        bytes32 effectType; // e.g. "WILD_DAUB"; zero for skins
        uint8 kind; // KIND_SKILL or KIND_SKIN
        uint16 charges; // uses per match
        uint8 maxPerLoadout;
        uint8 rarity;
        bool active;
    }

    /// @custom:storage-location erc7201:thebingofi.storage.SkillRegistry
    struct SkillRegistryStorage {
        uint256 nextSkillId;
        mapping(uint256 id => SkillDef) skills;
        mapping(bytes32 effectType => bool) effectTypeAllowed;
    }

    // keccak256(abi.encode(uint256(keccak256("thebingofi.storage.SkillRegistry")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_LOCATION = 0xb4688159f93aae917ade2356a2c71630ab55e4ffbc086b29efcbc5a67f154900;

    error SkillNotFound(uint256 id);
    error InvalidKind(uint8 kind);
    error EffectTypeNotAllowed(bytes32 effectType);
    error InvalidSkillDef();
    error KindChanged(uint256 id);
    error ZeroEffectType();

    event SkillRegistered(uint256 indexed id, SkillDef def);
    event SkillUpdated(uint256 indexed id, SkillDef def);
    event SkillActiveSet(uint256 indexed id, bool active);
    event EffectTypeAllowed(bytes32 indexed effectType, bool allowed);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address admin, uint48 adminDelay) external initializer {
        __AccessControlDefaultAdminRules_init(adminDelay, admin);
        _getStorage().nextSkillId = 1;
        _setEffectTypeAllowed("WILD_DAUB", true);
        _setEffectTypeAllowed("DOUBLE_CALL", true);
        _setEffectTypeAllowed("GHOST_CALL", true);
        _setEffectTypeAllowed("CELL_SWAP", true);
        _setEffectTypeAllowed("NULLIFY", true);
    }

    /// @notice Register a validated definition under the next id (ids start at 1).
    function register(SkillDef calldata def) external onlyRole(REGISTRAR_ROLE) returns (uint256 id) {
        _validate(def);
        SkillRegistryStorage storage $ = _getStorage();
        id = $.nextSkillId++;
        $.skills[id] = def;
        emit SkillRegistered(id, def);
    }

    /// @notice Replace a definition. Kind is fixed because the Collection's kind is set once.
    function updateSkill(uint256 id, SkillDef calldata def) external onlyRole(DEFAULT_ADMIN_ROLE) {
        SkillDef storage current = _skill(id);
        _validate(def);
        if (def.kind != current.kind) revert KindChanged(id);
        _getStorage().skills[id] = def;
        emit SkillUpdated(id, def);
    }

    function setActive(uint256 id, bool active) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _skill(id).active = active;
        emit SkillActiveSet(id, active);
    }

    function setEffectTypeAllowed(bytes32 effectType, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setEffectTypeAllowed(effectType, allowed);
    }

    function getSkill(uint256 id) external view returns (SkillDef memory) {
        return _skill(id);
    }

    function exists(uint256 id) public view returns (bool) {
        return id != 0 && id < _getStorage().nextSkillId;
    }

    /// @notice True when the id is registered and active.
    function isActive(uint256 id) external view returns (bool) {
        return _getStorage().skills[id].active;
    }

    function nextSkillId() external view returns (uint256) {
        return _getStorage().nextSkillId;
    }

    function isEffectTypeAllowed(bytes32 effectType) external view returns (bool) {
        return _getStorage().effectTypeAllowed[effectType];
    }

    function _validate(SkillDef calldata def) private view {
        if (def.kind == KIND_SKILL) {
            if (!_getStorage().effectTypeAllowed[def.effectType]) revert EffectTypeNotAllowed(def.effectType);
            if (def.charges == 0 || def.maxPerLoadout == 0) revert InvalidSkillDef();
        } else if (def.kind == KIND_SKIN) {
            if (def.effectType != 0 || def.charges != 0 || def.maxPerLoadout != 0) revert InvalidSkillDef();
        } else {
            revert InvalidKind(def.kind);
        }
    }

    function _setEffectTypeAllowed(bytes32 effectType, bool allowed) private {
        if (effectType == 0) revert ZeroEffectType();
        _getStorage().effectTypeAllowed[effectType] = allowed;
        emit EffectTypeAllowed(effectType, allowed);
    }

    function _skill(uint256 id) private view returns (SkillDef storage) {
        if (!exists(id)) revert SkillNotFound(id);
        return _getStorage().skills[id];
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function _getStorage() private pure returns (SkillRegistryStorage storage $) {
        assembly {
            $.slot := STORAGE_LOCATION
        }
    }
}
