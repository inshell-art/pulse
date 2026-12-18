// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPulseCoreV2} from "../interfaces/IPulseCoreV2.sol";

contract PulseCoreV2 is IPulseCoreV2 {
    function version() external pure override returns (bytes32 versionId) {
        return keccak256("pulse-core/2.0.0");
    }

    function initialize(Config calldata config, uint64 startTime)
        external pure override returns (State memory)
    {
        _validateConfig(config);
        return State(config.initAsk, config.initFloor, 0, startTime);
    }

    function quote(Config calldata config, State calldata state, uint64 timestamp)
        external pure override returns (uint128)
    {
        return _quote(config, state, _elapsed(config, state, timestamp));
    }

    function advance(Config calldata config, State calldata state, uint64 timestamp)
        external pure override returns (uint128 payment, uint128 premium, uint128 floorIncrease, State memory next)
    {
        uint256 elapsed = _elapsed(config, state, timestamp);
        payment = _quote(config, state, elapsed);

        uint256 cap = config.premiumCap;
        uint256 target = uint256(config.pts) * (elapsed == 0 ? 1 : elapsed);
        // floor(P*W/(P+W)) = P - ceil(P*P/(P+W)). P*P fits in 256 bits.
        premium = uint128(cap - 1 - (cap * cap - 1) / (cap + target));

        uint128 previous = state.previousPayment;
        if (previous != 0) {
            uint256 lower = previous < payment ? previous : payment;
            floorIncrease = uint128(uint256(config.floorCap) * (lower - state.floorPrice) / lower);
        }

        uint256 openingAsk = uint256(payment) + premium;
        if (openingAsk > type(uint128).max) revert NextAskOutOfRange(openingAsk);
        // The floor increase is covered by the payment, so the new floor is at most payment.
        next = State(uint128(openingAsk), state.floorPrice + floorIncrease, payment, timestamp);
    }

    function _validateConfig(Config calldata config) private pure {
        if (
            config.initFloor == 0 || config.initAsk <= config.initFloor || config.k == 0 || config.pts == 0
                || config.floorCap == 0 || config.floorCap > config.initFloor || config.floorCap > config.premiumCap
        ) revert InvalidConfig();
    }

    function _elapsed(Config calldata config, State calldata state, uint64 timestamp)
        private pure returns (uint256)
    {
        _validateConfig(config);
        if (state.floorPrice < config.initFloor || state.openingAsk < state.floorPrice) revert InvalidState();
        if (state.previousPayment == 0) {
            if (state.openingAsk != config.initAsk || state.floorPrice != config.initFloor) revert InvalidState();
        } else if (
            state.previousPayment < state.floorPrice || state.previousPayment > state.openingAsk
                || state.openingAsk - state.previousPayment >= config.premiumCap
        ) revert InvalidState();
        if (timestamp < state.epochStart) revert TimestampBeforeEpoch(timestamp, state.epochStart);
        return timestamp - state.epochStart;
    }

    function _quote(Config calldata config, State calldata state, uint256 elapsed) private pure returns (uint128) {
        uint256 spread = state.openingAsk - state.floorPrice;
        uint256 k = config.k;
        return uint128(uint256(state.floorPrice) + k * spread / (k + elapsed * spread));
    }
}
