// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {SkillCollection} from "../src/SkillCollection.sol";
import {Marketplace} from "../src/Marketplace.sol";
import {SkillFactory} from "../src/SkillFactory.sol";

/// @notice Deploys the stack (Registry and Marketplace behind UUPS proxies) and wires every role.
/// Env: PRIVATE_KEY, TREASURY_ADDRESS (required, not the deployer), VOUCHER_SIGNER, COLLECTION_URI, ADMIN_DELAY.
contract Deploy is Script {
    struct Config {
        address treasury;
        address voucherSigner; // zero = no voucher signer yet
        string collectionUri;
        uint48 adminDelay;
    }

    struct Deployed {
        address deployer;
        SkillRegistry registry;
        SkillCollection collection;
        Marketplace marketplace;
        SkillFactory factory;
        address registryImpl;
        address marketplaceImpl;
    }

    error TreasuryIsDeployer();
    error ZeroTreasury();

    function run() external returns (Deployed memory d) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        Config memory cfg = Config({
            treasury: vm.envAddress("TREASURY_ADDRESS"),
            voucherSigner: vm.envOr("VOUCHER_SIGNER", address(0)),
            collectionUri: vm.envOr("COLLECTION_URI", string("https://api.thebingofi.xyz/metadata/{id}.json")),
            adminDelay: SafeCast.toUint48(vm.envOr("ADMIN_DELAY", uint256(3 days)))
        });
        d = deploy(pk, cfg);
        _writeDeploymentJson(d, cfg.treasury);
    }

    /// @notice Deploy and wire everything, broadcasting as `pk`. Tests call this directly.
    function deploy(uint256 pk, Config memory cfg) public returns (Deployed memory d) {
        d.deployer = vm.addr(pk);
        if (cfg.treasury == address(0)) revert ZeroTreasury();
        if (cfg.treasury == d.deployer) revert TreasuryIsDeployer();

        vm.startBroadcast(pk);

        d.registryImpl = address(new SkillRegistry());
        d.registry = SkillRegistry(
            address(
                new ERC1967Proxy(d.registryImpl, abi.encodeCall(SkillRegistry.initialize, (d.deployer, cfg.adminDelay)))
            )
        );
        d.collection = new SkillCollection(cfg.collectionUri, d.deployer, cfg.adminDelay, cfg.treasury);
        d.marketplaceImpl = address(new Marketplace());
        d.marketplace = Marketplace(
            address(
                new ERC1967Proxy(
                    d.marketplaceImpl,
                    abi.encodeCall(
                        Marketplace.initialize, (d.deployer, cfg.adminDelay, cfg.treasury, d.registry, d.collection)
                    )
                )
            )
        );
        d.factory = new SkillFactory(d.deployer, cfg.adminDelay, d.registry, d.collection, d.marketplace);

        // Only the Marketplace mints and only the Factory configures, registers and lists.
        d.collection.grantRole(d.collection.MINTER_ROLE(), address(d.marketplace));
        d.collection.grantRole(d.collection.CONFIGURATOR_ROLE(), address(d.factory));
        d.registry.grantRole(d.registry.REGISTRAR_ROLE(), address(d.factory));
        d.marketplace.grantRole(d.marketplace.SALES_ROLE(), address(d.factory));
        if (cfg.voucherSigner != address(0)) {
            d.marketplace.grantRole(d.marketplace.VOUCHER_SIGNER_ROLE(), cfg.voucherSigner);
        }
        d.factory.grantRole(d.factory.CREATOR_ROLE(), d.deployer);

        vm.stopBroadcast();

        console.log("Deployer:        ", d.deployer);
        console.log("Treasury:        ", cfg.treasury);
        console.log("Voucher signer:  ", cfg.voucherSigner);
        console.log("SkillRegistry:   ", address(d.registry));
        console.log("SkillCollection: ", address(d.collection));
        console.log("Marketplace:     ", address(d.marketplace));
        console.log("SkillFactory:    ", address(d.factory));
    }

    /// @dev Proxies are recorded under the v1 names so consumers keep one address per contract.
    function _writeDeploymentJson(Deployed memory d, address treasury) internal {
        string memory contractsKey = "contracts";
        vm.serializeAddress(contractsKey, "SkillRegistry", address(d.registry));
        vm.serializeAddress(contractsKey, "SkillFactory", address(d.factory));
        vm.serializeAddress(contractsKey, "SkillCollection", address(d.collection));
        string memory contractsJson = vm.serializeAddress(contractsKey, "Marketplace", address(d.marketplace));

        string memory implsKey = "implementations";
        vm.serializeAddress(implsKey, "SkillRegistry", d.registryImpl);
        string memory implsJson = vm.serializeAddress(implsKey, "Marketplace", d.marketplaceImpl);

        string memory rootKey = "root";
        vm.serializeUint(rootKey, "chainId", block.chainid);
        vm.serializeString(rootKey, "contracts", contractsJson);
        vm.serializeString(rootKey, "implementations", implsJson);
        vm.serializeAddress(rootKey, "treasury", treasury);
        string memory finalJson = vm.serializeUint(rootKey, "timestamp", block.timestamp);

        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(finalJson, path);
        console.log("Deployments JSON:", path);
    }
}
