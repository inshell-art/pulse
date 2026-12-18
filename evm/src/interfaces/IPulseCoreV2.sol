// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Stateless Pulse V2 calculator. The caller owns settlement and state.
interface IPulseCoreV2 {
    struct Config {
        uint128 initAsk;      // Payment ticks.
        uint128 initFloor;    // Payment ticks.
        uint128 k;           // Tick-seconds.
        uint128 pts;         // Ticks per second.
        uint128 premiumCap;  // P, in ticks.
        uint128 floorCap;    // F, in ticks.
    }

    struct State {
        uint128 openingAsk;
        uint128 floorPrice;
        uint128 previousPayment; // Zero until the first successful sale.
        uint64 epochStart;       // Whole seconds.
    }

    error InvalidConfig();
    error InvalidState();
    error TimestampBeforeEpoch(uint64 timestamp, uint64 epochStart);
    error NextAskOutOfRange(uint256 nextAsk);

    function version() external pure returns (bytes32 versionId);

    function initialize(Config calldata config, uint64 startTime) external pure returns (State memory);

    function quote(Config calldata config, State calldata state, uint64 timestamp) external pure returns (uint128);

    function advance(Config calldata config, State calldata state, uint64 timestamp)
        external pure returns (uint128 payment, uint128 premium, uint128 floorIncrease, State memory next);
}
