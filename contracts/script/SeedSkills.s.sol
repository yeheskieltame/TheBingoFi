// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {SkillFactory} from "../src/SkillFactory.sol";

/// @notice Releases the five starter skills (ids 1-5) through SkillFactory.createSkill.
/// Reads the factory from deployments/<chainId>.json; the caller needs CREATOR_ROLE.
contract SeedSkills is Script {
    struct Starter {
        bytes32 effectType;
        uint256 maxSupply;
        uint128 basePrice;
        uint32 maxPerTx;
        uint32 maxPerWallet; // 0 = unlimited
    }

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        string memory json = vm.readFile(string.concat("deployments/", vm.toString(block.chainid), ".json"));
        seed(pk, SkillFactory(vm.parseJsonAddress(json, ".contracts.SkillFactory")));
    }

    /// @notice Smaller supply pairs with a higher base price and tighter purchase caps.
    function starters() public pure returns (Starter[5] memory) {
        return [
            Starter("WILD_DAUB", 1000, 0.0005 ether, 5, 0),
            Starter("DOUBLE_CALL", 500, 0.0008 ether, 5, 0),
            Starter("GHOST_CALL", 250, 0.001 ether, 5, 0),
            Starter("CELL_SWAP", 100, 0.002 ether, 2, 3),
            Starter("NULLIFY", 10, 0.01 ether, 1, 1)
        ];
    }

    function seed(uint256 pk, SkillFactory factory) public returns (uint256[5] memory ids) {
        Starter[5] memory list = starters();
        vm.startBroadcast(pk);
        for (uint256 i = 0; i < list.length; ++i) {
            // Power stays flat (1 charge, 1 per loadout): scarcity sells prestige, not strength.
            ids[i] = factory.createSkill(
                SkillRegistry.SkillDef({
                    effectType: list[i].effectType, kind: 0, charges: 1, maxPerLoadout: 1, rarity: 1, active: true
                }),
                list[i].maxSupply,
                false,
                list[i].basePrice,
                list[i].maxPerTx,
                list[i].maxPerWallet
            );
            console.log("released skill id", ids[i]);
        }
        vm.stopBroadcast();
    }
}
