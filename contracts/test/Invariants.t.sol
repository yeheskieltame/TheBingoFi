// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {BaseTest} from "./BaseTest.sol";
import {Marketplace} from "../src/Marketplace.sol";
import {SkillCollection} from "../src/SkillCollection.sol";

/// @dev Drives buys, vouchers, burns, transfers, withdrawals and time; only calls that should succeed.
contract MarketHandler is Test {
    Marketplace internal immutable market;
    SkillCollection internal immutable collection;
    uint256 internal immutable signerPk;
    uint256[] internal ids;
    address[] internal actors;

    uint256 public ghostPaid;
    uint256 public ghostWithdrawn;
    uint256 internal nextNonce = 1;

    constructor(Marketplace market_, SkillCollection collection_, uint256 signerPk_, uint256[] memory ids_) {
        market = market_;
        collection = collection_;
        signerPk = signerPk_;
        ids = ids_;
        for (uint256 i = 0; i < 4; ++i) {
            actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        }
    }

    function actorList() external view returns (address[] memory) {
        return actors;
    }

    function buy(uint256 actorSeed, uint256 idSeed, uint256 amount, uint256 overpay) external {
        address actor = actors[actorSeed % actors.length];
        uint256 id = ids[idSeed % ids.length];
        Marketplace.Sale memory sale = market.sales(id);
        if (sale.basePrice == 0) return;
        amount = bound(amount, 1, sale.maxPerTx);
        if (amount > collection.maxSupply(id) - collection.totalSupply(id)) return;
        if (sale.maxPerWallet != 0 && market.purchased(id, actor) + amount > sale.maxPerWallet) return;

        uint256 total = market.quote(id, amount);
        overpay = bound(overpay, 0, 1 ether);
        vm.deal(actor, total + overpay);
        vm.prank(actor);
        market.buy{value: total + overpay}(id, amount, total, block.timestamp);
        ghostPaid += total;
    }

    function redeem(uint256 actorSeed, uint256 idSeed, uint256 amount) external {
        uint256 id = ids[idSeed % ids.length];
        uint256 remaining = collection.maxSupply(id) - collection.totalSupply(id);
        if (remaining == 0) return;
        Marketplace.Voucher memory v = Marketplace.Voucher({
            to: actors[actorSeed % actors.length],
            id: id,
            amount: bound(amount, 1, remaining),
            nonce: nextNonce++,
            deadline: block.timestamp
        });
        (uint8 sigV, bytes32 r, bytes32 s) = vm.sign(signerPk, market.voucherDigest(v));
        market.redeem(v, abi.encodePacked(r, s, sigV));
    }

    function burn(uint256 actorSeed, uint256 idSeed, uint256 amount) external {
        address actor = actors[actorSeed % actors.length];
        uint256 id = ids[idSeed % ids.length];
        uint256 balance = collection.balanceOf(actor, id);
        if (balance == 0) return;
        vm.prank(actor);
        collection.burn(actor, id, bound(amount, 1, balance));
    }

    function transfer(uint256 fromSeed, uint256 toSeed, uint256 idSeed, uint256 amount) external {
        address from = actors[fromSeed % actors.length];
        address to = actors[toSeed % actors.length];
        uint256 id = ids[idSeed % ids.length];
        uint256 balance = collection.balanceOf(from, id);
        if (balance == 0 || collection.soulbound(id)) return;
        vm.prank(from);
        collection.safeTransferFrom(from, to, id, bound(amount, 1, balance), "");
    }

    function withdraw() external {
        ghostWithdrawn += address(market).balance;
        market.withdraw();
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 3 days));
    }
}

contract InvariantsTest is BaseTest {
    MarketHandler internal handler;
    uint256[] internal ids;

    function setUp() public override {
        super.setUp();
        ids.push(_release(30, 0.001 ether, 5, 0));
        ids.push(_release(8, 0.01 ether, 2, 3));
        vm.prank(admin);
        ids.push(factory.createSkill(_skinDef(), 20, true, 0, 0, 0)); // voucher-only, soulbound

        handler = new MarketHandler(marketplace, collection, signerPk, ids);
        targetContract(address(handler));
    }

    function invariant_SupplyNeverExceedsCap() public view {
        for (uint256 i = 0; i < ids.length; ++i) {
            assertLe(collection.totalSupply(ids[i]), collection.maxSupply(ids[i]));
        }
    }

    function invariant_BalancesSumToSupply() public view {
        address[] memory actors = handler.actorList();
        for (uint256 i = 0; i < ids.length; ++i) {
            uint256 sum;
            for (uint256 j = 0; j < actors.length; ++j) {
                sum += collection.balanceOf(actors[j], ids[i]);
            }
            assertEq(sum, collection.totalSupply(ids[i]));
        }
    }

    function invariant_EthBalanceIsPaidMinusWithdrawn() public view {
        assertEq(address(marketplace).balance, handler.ghostPaid() - handler.ghostWithdrawn());
        assertEq(treasury.balance, handler.ghostWithdrawn());
    }
}
