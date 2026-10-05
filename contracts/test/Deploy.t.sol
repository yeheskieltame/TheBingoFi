// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {SeedSkills} from "../script/SeedSkills.s.sol";
import {SkillRegistry} from "../src/SkillRegistry.sol";
import {Marketplace} from "../src/Marketplace.sol";

contract DeployScriptTest is Test {
    uint48 internal constant DELAY = 3 days;
    string internal constant URI = "https://api.thebingofi.xyz/metadata/{id}.json";

    Deploy internal script;
    address internal deployer;
    uint256 internal deployerPk;
    address internal treasury = makeAddr("treasury");
    address internal voucherSigner = makeAddr("voucherSigner");

    function setUp() public {
        script = new Deploy();
        (deployer, deployerPk) = makeAddrAndKey("deployer");
    }

    function _config(address signer_) internal view returns (Deploy.Config memory) {
        return Deploy.Config({treasury: treasury, voucherSigner: signer_, collectionUri: URI, adminDelay: DELAY});
    }

    function _implementation(address proxy) internal view returns (address) {
        return address(uint160(uint256(vm.load(proxy, ERC1967Utils.IMPLEMENTATION_SLOT))));
    }

    function test_Deploy_WiresEveryRole() public {
        Deploy.Deployed memory d = script.deploy(deployerPk, _config(voucherSigner));

        assertEq(d.deployer, deployer);
        assertEq(_implementation(address(d.registry)), d.registryImpl);
        assertEq(_implementation(address(d.marketplace)), d.marketplaceImpl);

        // Admin: the deployer, behind the delayed two-step rules, on all four contracts.
        assertEq(d.registry.defaultAdmin(), deployer);
        assertEq(d.collection.defaultAdmin(), deployer);
        assertEq(d.marketplace.defaultAdmin(), deployer);
        assertEq(d.factory.defaultAdmin(), deployer);
        assertEq(d.registry.defaultAdminDelay(), DELAY);
        assertEq(d.collection.defaultAdminDelay(), DELAY);
        assertEq(d.marketplace.defaultAdminDelay(), DELAY);
        assertEq(d.factory.defaultAdminDelay(), DELAY);

        // Collection: only the Marketplace mints, only the Factory configures.
        assertTrue(d.collection.hasRole(d.collection.MINTER_ROLE(), address(d.marketplace)));
        assertTrue(d.collection.hasRole(d.collection.CONFIGURATOR_ROLE(), address(d.factory)));
        assertFalse(d.collection.hasRole(d.collection.MINTER_ROLE(), deployer));
        assertFalse(d.collection.hasRole(d.collection.CONFIGURATOR_ROLE(), deployer));
        assertFalse(d.collection.hasRole(d.collection.MINTER_ROLE(), address(d.factory)));

        // Registry and Marketplace: the Factory registers and lists.
        assertTrue(d.registry.hasRole(d.registry.REGISTRAR_ROLE(), address(d.factory)));
        assertFalse(d.registry.hasRole(d.registry.REGISTRAR_ROLE(), deployer));
        assertTrue(d.marketplace.hasRole(d.marketplace.SALES_ROLE(), address(d.factory)));
        assertFalse(d.marketplace.hasRole(d.marketplace.SALES_ROLE(), deployer));
        assertTrue(d.marketplace.hasRole(d.marketplace.VOUCHER_SIGNER_ROLE(), voucherSigner));
        assertFalse(d.marketplace.hasRole(d.marketplace.VOUCHER_SIGNER_ROLE(), deployer));

        // Factory: the deployer releases skills.
        assertTrue(d.factory.hasRole(d.factory.CREATOR_ROLE(), deployer));

        // Treasury is separate from the deployer and receives sales and royalties.
        assertEq(d.marketplace.treasury(), treasury);
        (address receiver, uint256 royalty) = d.collection.royaltyInfo(1, 10_000);
        assertEq(receiver, treasury);
        assertEq(royalty, 500);

        // Cross-references.
        assertEq(address(d.marketplace.registry()), address(d.registry));
        assertEq(address(d.marketplace.collection()), address(d.collection));
        assertEq(address(d.factory.registry()), address(d.registry));
        assertEq(address(d.factory.collection()), address(d.collection));
        assertEq(address(d.factory.marketplace()), address(d.marketplace));
        assertEq(d.collection.uri(1), URI);
    }

    function test_Deploy_WithoutVoucherSigner() public {
        Deploy.Deployed memory d = script.deploy(deployerPk, _config(address(0)));
        bytes32 role = d.marketplace.VOUCHER_SIGNER_ROLE();
        assertFalse(d.marketplace.hasRole(role, address(0)));
        assertFalse(d.marketplace.hasRole(role, voucherSigner));
        assertFalse(d.marketplace.hasRole(role, deployer));
    }

    function test_Deploy_RejectsTreasuryEqualToDeployer() public {
        Deploy.Config memory cfg = _config(voucherSigner);
        cfg.treasury = deployer;
        vm.expectRevert(Deploy.TreasuryIsDeployer.selector);
        script.deploy(deployerPk, cfg);
    }

    function test_Deploy_RejectsZeroTreasury() public {
        Deploy.Config memory cfg = _config(voucherSigner);
        cfg.treasury = address(0);
        vm.expectRevert(Deploy.ZeroTreasury.selector);
        script.deploy(deployerPk, cfg);
    }

    function test_Run_ReadsEnvAndWritesManifest() public {
        vm.setEnv("PRIVATE_KEY", vm.toString(deployerPk));
        vm.setEnv("TREASURY_ADDRESS", vm.toString(treasury));
        vm.setEnv("VOUCHER_SIGNER", vm.toString(voucherSigner));
        vm.setEnv("ADMIN_DELAY", "86400");
        vm.setEnv("COLLECTION_URI", "ipfs://bingo/{id}.json");

        Deploy.Deployed memory d = script.run();
        assertEq(d.marketplace.defaultAdminDelay(), 1 days);
        assertEq(d.collection.uri(1), "ipfs://bingo/{id}.json");
        assertTrue(d.marketplace.hasRole(d.marketplace.VOUCHER_SIGNER_ROLE(), voucherSigner));

        string memory json = vm.readFile(string.concat("deployments/", vm.toString(block.chainid), ".json"));
        assertEq(vm.parseJsonUint(json, ".chainId"), block.chainid);
        assertEq(vm.parseJsonAddress(json, ".contracts.SkillRegistry"), address(d.registry));
        assertEq(vm.parseJsonAddress(json, ".contracts.Marketplace"), address(d.marketplace));
        assertEq(vm.parseJsonAddress(json, ".contracts.SkillCollection"), address(d.collection));
        assertEq(vm.parseJsonAddress(json, ".contracts.SkillFactory"), address(d.factory));
        assertEq(vm.parseJsonAddress(json, ".implementations.SkillRegistry"), d.registryImpl);
        assertEq(vm.parseJsonAddress(json, ".implementations.Marketplace"), d.marketplaceImpl);
        assertEq(vm.parseJsonAddress(json, ".treasury"), treasury);
    }

    function test_SeedSkills_ReleasesTheStarters() public {
        Deploy.Deployed memory d = script.deploy(deployerPk, _config(voucherSigner));
        SeedSkills seeder = new SeedSkills();
        uint256[5] memory ids = seeder.seed(deployerPk, d.factory);

        SeedSkills.Starter[5] memory starters = seeder.starters();
        for (uint256 i = 0; i < 5; ++i) {
            assertEq(ids[i], i + 1);
            SkillRegistry.SkillDef memory def = d.registry.getSkill(ids[i]);
            assertEq(def.effectType, starters[i].effectType);
            assertEq(def.kind, 0);
            assertEq(def.charges, 1);
            assertEq(def.maxPerLoadout, 1);
            assertTrue(def.active);
            assertEq(d.collection.maxSupply(ids[i]), starters[i].maxSupply);
            assertFalse(d.collection.soulbound(ids[i]));
            Marketplace.Sale memory sale = d.marketplace.sales(ids[i]);
            assertEq(sale.basePrice, starters[i].basePrice);
            assertEq(sale.maxPerTx, starters[i].maxPerTx);
            assertEq(sale.maxPerWallet, starters[i].maxPerWallet);
        }
        assertEq(d.registry.getSkill(5).effectType, "NULLIFY");
        assertEq(d.marketplace.priceOf(5), 0.01 ether);
        assertEq(d.marketplace.sales(5).maxPerWallet, 1);
    }
}
