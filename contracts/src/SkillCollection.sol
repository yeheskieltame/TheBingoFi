// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC1155Supply} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol";
import {ERC1155Burnable} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Burnable.sol";
import {ERC1155Pausable} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Pausable.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";

/// @title SkillCollection
/// @notice One ERC-1155 for every TheBingoFi skill and skin; tokenId == SkillRegistry id.
/// Ownership only: gameplay effects run on the game server. Not upgradeable.
contract SkillCollection is ERC1155Supply, ERC1155Burnable, ERC1155Pausable, ERC2981, AccessControlDefaultAdminRules {
    /// @notice Mints tokens (held by the Marketplace).
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    /// @notice Sets the one-time per-id config (held by the SkillFactory).
    bytes32 public constant CONFIGURATOR_ROLE = keccak256("CONFIGURATOR_ROLE");

    uint256 public constant MAX_SUPPLY_LIMIT = 1e9;
    uint96 public constant MAX_ROYALTY_BPS = 1000;
    uint8 public constant KIND_SKILL = 0;
    uint8 public constant KIND_SKIN = 1;

    /// @dev ERC-4906 interface id, advertised so indexers refresh metadata on BatchMetadataUpdate.
    bytes4 private constant ERC4906_INTERFACE_ID = 0x49064906;

    struct TokenConfig {
        uint64 maxSupply;
        bool soulbound;
        uint8 kind;
        bool configured;
    }

    mapping(uint256 id => TokenConfig) private _configs;

    error AlreadyConfigured(uint256 id);
    error NotConfigured(uint256 id);
    error InvalidMaxSupply(uint256 maxSupply);
    error InvalidKind(uint8 kind);
    error ExceedsMaxSupply(uint256 id, uint256 requested, uint256 remaining);
    error SoulboundTransfer(uint256 id);
    error RoyaltyTooHigh(uint96 feeBps);

    event TokenConfigured(uint256 indexed id, uint256 maxSupply, bool soulbound, uint8 kind);
    event DefaultRoyaltyUpdated(address indexed receiver, uint96 feeBps);

    constructor(string memory uri_, address admin, uint48 adminDelay, address royaltyReceiver)
        ERC1155(uri_)
        AccessControlDefaultAdminRules(adminDelay, admin)
    {
        _setRoyalty(royaltyReceiver, 500); // 5%
    }

    /// @notice Set an id's supply cap, soulbound flag and kind. Once per id.
    function configure(uint256 id, uint256 maxSupply_, bool soulbound_, uint8 kind_)
        external
        onlyRole(CONFIGURATOR_ROLE)
    {
        if (_configs[id].configured) revert AlreadyConfigured(id);
        if (maxSupply_ == 0 || maxSupply_ > MAX_SUPPLY_LIMIT) revert InvalidMaxSupply(maxSupply_);
        if (kind_ > KIND_SKIN) revert InvalidKind(kind_);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 cap = uint64(maxSupply_); // bounded by MAX_SUPPLY_LIMIT above
        _configs[id] = TokenConfig({maxSupply: cap, soulbound: soulbound_, kind: kind_, configured: true});
        emit TokenConfigured(id, maxSupply_, soulbound_, kind_);
    }

    /// @notice Mint within the id's cap. The cap counts circulating supply, so a burn frees a unit.
    function mint(address to, uint256 id, uint256 amount) external onlyRole(MINTER_ROLE) {
        TokenConfig memory config = _configs[id];
        if (!config.configured) revert NotConfigured(id);
        uint256 supply = totalSupply(id);
        if (amount > config.maxSupply - supply) revert ExceedsMaxSupply(id, amount, config.maxSupply - supply);
        _mint(to, id, amount, "");
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Update the metadata URI template; tells indexers every token changed.
    function setURI(string calldata newUri) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setURI(newUri);
        emit IERC4906.BatchMetadataUpdate(0, type(uint256).max);
    }

    /// @notice Update the EIP-2981 default royalty, capped at MAX_ROYALTY_BPS.
    function setDefaultRoyalty(address receiver, uint96 feeBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps > MAX_ROYALTY_BPS) revert RoyaltyTooHigh(feeBps);
        _setRoyalty(receiver, feeBps);
    }

    function maxSupply(uint256 id) external view returns (uint256) {
        return _configs[id].maxSupply;
    }

    function soulbound(uint256 id) external view returns (bool) {
        return _configs[id].soulbound;
    }

    function kind(uint256 id) external view returns (uint8) {
        return _configs[id].kind;
    }

    function configured(uint256 id) external view returns (bool) {
        return _configs[id].configured;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC1155, ERC2981, AccessControlDefaultAdminRules)
        returns (bool)
    {
        return interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);
    }

    function _setRoyalty(address receiver, uint96 feeBps) private {
        _setDefaultRoyalty(receiver, feeBps);
        emit DefaultRoyaltyUpdated(receiver, feeBps);
    }

    /// @dev Soulbound ids may be minted and burned but never moved between holders.
    function _update(address from, address to, uint256[] memory ids, uint256[] memory values)
        internal
        override(ERC1155, ERC1155Supply, ERC1155Pausable)
    {
        if (from != address(0) && to != address(0)) {
            for (uint256 i = 0; i < ids.length; ++i) {
                if (_configs[ids[i]].soulbound) revert SoulboundTransfer(ids[i]);
            }
        }
        super._update(from, to, ids, values);
    }
}
