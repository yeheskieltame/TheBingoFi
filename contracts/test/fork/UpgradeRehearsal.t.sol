// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {SkillRegistry} from "../../src/SkillRegistry.sol";
import {Marketplace} from "../../src/Marketplace.sol";

/// @notice Rehearses an upgrade against LIVE state on a local fork: upgrades the deployed proxies to implementations
/// built from this tree and proves every stored value, the escrowed ETH and buying still work. Nothing is broadcast.
/// Run: FORK_RPC=https://sepolia-rpc.giwa.io/ forge test --match-contract UpgradeRehearsal -vv (skipped without it).
contract UpgradeRehearsalTest is Test {
    SkillRegistry constant REGISTRY = SkillRegistry(0x81776A9D532B3e4Cc79f4A2D16f20285f0Ec3F54);
    Marketplace constant MARKET = Marketplace(payable(0x53926A22912Afa178b7D6BfC2181D9FE2616aC82));

    function test_UpgradeKeepsLiveState() public {
        string memory rpc = vm.envOr("FORK_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);

        uint256 next = REGISTRY.nextSkillId();
        bytes[] memory defs = new bytes[](next);
        bytes[] memory sales = new bytes[](next);
        for (uint256 id = 1; id < next; ++id) {
            defs[id] = abi.encode(REGISTRY.getSkill(id));
            sales[id] = abi.encode(MARKET.sales(id));
        }
        bytes memory market = abi.encode(
            MARKET.treasury(), MARKET.registry(), MARKET.collection(), MARKET.pricingParams(), MARKET.defaultAdmin()
        );
        uint256 escrow = address(MARKET).balance;
        address admin = REGISTRY.defaultAdmin();
        address oldRegistryImpl = _impl(address(REGISTRY));

        vm.startPrank(admin);
        REGISTRY.upgradeToAndCall(address(new SkillRegistry()), "");
        MARKET.upgradeToAndCall(address(new Marketplace()), "");
        vm.stopPrank();

        assertTrue(_impl(address(REGISTRY)) != oldRegistryImpl, "registry implementation swapped");
        assertEq(REGISTRY.nextSkillId(), next);
        for (uint256 id = 1; id < next; ++id) {
            assertEq(abi.encode(REGISTRY.getSkill(id)), defs[id], "skill definition kept");
            assertEq(abi.encode(MARKET.sales(id)), sales[id], "sale kept");
        }
        assertEq(
            abi.encode(
                MARKET.treasury(), MARKET.registry(), MARKET.collection(), MARKET.pricingParams(), MARKET.defaultAdmin()
            ),
            market,
            "marketplace config kept"
        );
        assertEq(address(MARKET).balance, escrow, "escrowed ETH kept");
        assertEq(REGISTRY.defaultAdmin(), admin);

        // A player can still buy skill 1 after the upgrade.
        address buyer = makeAddr("buyer");
        uint256 price = MARKET.quote(1, 1);
        vm.deal(buyer, price);
        vm.prank(buyer);
        MARKET.buy{value: price}(1, 1, price, block.timestamp + 1 hours);
        assertEq(MARKET.purchased(1, buyer), 1);
        assertEq(address(MARKET).balance, escrow + price);
        emit log_named_uint("skills checked", next - 1);
        emit log_named_decimal_uint("escrowed ETH kept", escrow, 18);
    }

    function _impl(address proxy) private view returns (address) {
        return address(uint160(uint256(vm.load(proxy, ERC1967Utils.IMPLEMENTATION_SLOT))));
    }
}
