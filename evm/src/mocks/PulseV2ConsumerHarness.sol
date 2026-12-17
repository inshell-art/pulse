// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPulseCoreV2} from "../interfaces/IPulseCoreV2.sol";

/// @notice Test-only native settlement, with one wei per tick.
contract PulseV2ConsumerHarness {
    error AskAboveLimit();
    error InsufficientPayment();
    error TreasuryTransferFailed();
    error RefundFailed();
    error TimestampOutOfRange();
    error Reentrancy();

    event Sale(uint256 indexed number, uint128 payment);

    IPulseCoreV2 public immutable core;
    address payable public immutable treasury;
    IPulseCoreV2.Config private _config;
    IPulseCoreV2.State private _state;
    uint256 public sales;
    bool private _settling;

    constructor(IPulseCoreV2 calculator, address payable destination, IPulseCoreV2.Config memory config, uint64 start) {
        core = calculator;
        treasury = destination;
        _config = config;
        _state = calculator.initialize(config, start);
    }

    function state() external view returns (IPulseCoreV2.State memory) {
        return _state;
    }

    function buy(uint128 limit) external payable {
        if (_settling) revert Reentrancy();
        _settling = true;
        if (block.timestamp > type(uint64).max) revert TimestampOutOfRange();
        (uint128 payment,,, IPulseCoreV2.State memory next) = core.advance(_config, _state, uint64(block.timestamp));
        if (payment > limit) revert AskAboveLimit();
        if (msg.value < payment) revert InsufficientPayment();

        _state = next;
        uint256 number = ++sales;
        (bool paid,) = treasury.call{value: payment}("");
        if (!paid) revert TreasuryTransferFailed();
        if (msg.value > payment) {
            (bool refunded,) = payable(msg.sender).call{value: msg.value - payment}("");
            if (!refunded) revert RefundFailed();
        }
        _settling = false;
        emit Sale(number, payment);
    }
}

/// @notice Test-only buyer whose refund reverts after the treasury call.
contract PulseV2RejectRefundHarness {
    function buy(PulseV2ConsumerHarness consumer, uint128 limit) external payable {
        consumer.buy{value: msg.value}(limit);
    }

    receive() external payable {
        revert();
    }
}
