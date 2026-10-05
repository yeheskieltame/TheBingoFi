// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SkillRegistry} from "../../src/SkillRegistry.sol";
import {Marketplace} from "../../src/Marketplace.sol";

/// @dev Next-version stand-ins: same storage, one new function.
contract SkillRegistryV2Mock is SkillRegistry {
    function version() external pure returns (uint256) {
        return 2;
    }
}

contract MarketplaceV2Mock is Marketplace {
    function version() external pure returns (uint256) {
        return 2;
    }
}
