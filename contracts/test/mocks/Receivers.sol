// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC1155Receiver} from "@openzeppelin/contracts/token/ERC1155/IERC1155Receiver.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {Marketplace} from "../../src/Marketplace.sol";

/// @dev Accepts ERC-1155 but has no receive(): refunds and withdrawals to it fail.
contract NoEtherReceiver is IERC1155Receiver {
    function buy(Marketplace market, uint256 id, uint256 amount) external payable {
        market.buy{value: msg.value}(id, amount, type(uint256).max, block.timestamp);
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC165).interfaceId;
    }
}

/// @dev Re-enters buy() from the mint callback and records why the inner call failed.
contract ReentrantBuyer is IERC1155Receiver {
    Marketplace private immutable market;
    uint256 private immutable id;
    bool private entered;
    bytes public reentryError;

    constructor(Marketplace market_, uint256 id_) {
        market = market_;
        id = id_;
    }

    function attack(uint256 price) external payable {
        market.buy{value: price}(id, 1, type(uint256).max, block.timestamp);
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external returns (bytes4) {
        if (!entered) {
            entered = true;
            uint256 price = market.priceOf(id);
            try market.buy{value: price}(id, 1, type(uint256).max, block.timestamp) {}
            catch (bytes memory err) {
                reentryError = err;
            }
        }
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC165).interfaceId;
    }

    receive() external payable {}
}
