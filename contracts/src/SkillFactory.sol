// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {SkillRegistry} from "./SkillRegistry.sol";
import {SkillCollection} from "./SkillCollection.sol";
import {Marketplace} from "./Marketplace.sol";

/// @title SkillFactory
/// @notice The single release path: one createSkill call registers the definition,
/// configures the token and (when priced) opens the sale. Not upgradeable.
contract SkillFactory is AccessControlDefaultAdminRules {
    /// @notice Releases new skills and skins (the platform).
    bytes32 public constant CREATOR_ROLE = keccak256("CREATOR_ROLE");

    SkillRegistry public immutable registry;
    SkillCollection public immutable collection;
    Marketplace public immutable marketplace;

    error ZeroAddress();

    event SkillCreated(
        uint256 indexed id, bytes32 indexed effectType, uint8 kind, uint256 maxSupply, bool soulbound, uint128 basePrice
    );

    constructor(
        address admin,
        uint48 adminDelay,
        SkillRegistry registry_,
        SkillCollection collection_,
        Marketplace marketplace_
    ) AccessControlDefaultAdminRules(adminDelay, admin) {
        if (
            address(registry_) == address(0) || address(collection_) == address(0)
                || address(marketplace_) == address(0)
        ) {
            revert ZeroAddress();
        }
        registry = registry_;
        collection = collection_;
        marketplace = marketplace_;
    }

    /// @notice Release a skill or skin. basePrice 0 makes it voucher-only (no sale).
    function createSkill(
        SkillRegistry.SkillDef calldata def,
        uint256 maxSupply,
        bool soulbound,
        uint128 basePrice,
        uint32 maxPerTx,
        uint32 maxPerWallet
    ) external onlyRole(CREATOR_ROLE) returns (uint256 id) {
        id = registry.register(def);
        collection.configure(id, maxSupply, soulbound, def.kind);
        if (basePrice > 0) marketplace.createSale(id, basePrice, maxPerTx, maxPerWallet);
        emit SkillCreated(id, def.effectType, def.kind, maxSupply, soulbound, basePrice);
    }
}
