---
title: Read Chainlink Data Feeds Safely from a Solidity Contract
publishedDate: '2026-09-22'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: >-
  Build and test a Solidity price-feed reader that validates positive answers
  and freshness, reads feed decimals, and avoids hard-coded network assumptions.
thumbnail: /images/solidity-chainlink-data-feeds-thumbnail.webp
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: ethereum
    name: Ethereum
    color: red
---

A price returned by an oracle is not automatically safe to use in an application. This tutorial reads a Chainlink Data Feed through its proxy, checks the answer and timestamp, and keeps the feed's decimal precision explicit.

## 🌟 What You Will Build

The reader accepts a feed proxy address and a maximum age at deployment, then exposes the raw answer, its decimals, and its update time. The example deliberately does not hard-code a feed address: feed addresses and supported pairs depend on the network. Chainlink recommends using the feed proxy and checking `updatedAt` for freshness; see the [Data Feeds guide](https://docs.chain.link/data-feeds/using-data-feeds) and [API reference](https://docs.chain.link/data-feeds/api-reference).

## 📋 Prerequisites

- Foundry installed, including `forge` and `cast`.
- Node.js and npm for the Chainlink dependency.
- Basic Solidity and EVM familiarity.
- An RPC endpoint and a funded test account only if you choose to deploy to a public test network.

The local tests use a small mock feed and require no wallet, RPC credentials, or testnet funds.

## 🛠️ Step 1: Create a Foundry Project and Add the Interface Package

Initialize a project and install the maintained Chainlink contracts package. Add the npm package directory to Foundry's library path so the Solidity import resolves.

```bash
forge init chainlink-price-reader --no-git
cd chainlink-price-reader
npm install @chainlink/contracts
```

Add the following settings to `foundry.toml`. If your file already has a `[profile.default]` section, merge the library and remapping values into it instead of adding a duplicate section.

```toml filename="foundry.toml"
[profile.default]
src = "src"
out = "out"
libs = ["lib", "node_modules"]
remappings = ["@chainlink/contracts/=node_modules/@chainlink/contracts/"]
```

The interface import uses the package's current shared path. Let the installed package's pragma and your compiler configuration determine a compatible Solidity compiler rather than copying an unrelated compiler version.

## 🛠️ Step 2: Implement a Freshness-Checked Reader

Create `src/EthUsdReader.sol`. The reader checks configuration once, then rejects invalid or stale values on every read. `latestRoundData()` returns an `int256` answer and an `updatedAt` timestamp; `decimals()` tells consumers how to interpret the answer's scale.

```solidity filename="EthUsdReader.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AggregatorV3Interface} from "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

contract EthUsdReader {
    AggregatorV3Interface private immutable dataFeed;
    uint256 private immutable maxAge;

    error InvalidFeedAddress();
    error InvalidMaxAge();
    error InvalidPrice();
    error InvalidTimestamp();
    error StalePrice();

    constructor(address feedAddress, uint256 maxAgeSeconds) {
        if (feedAddress == address(0) || feedAddress.code.length == 0) {
            revert InvalidFeedAddress();
        }
        if (maxAgeSeconds == 0) revert InvalidMaxAge();

        dataFeed = AggregatorV3Interface(feedAddress);
        maxAge = maxAgeSeconds;
    }

    function readPrice()
        external
        view
        returns (int256 answer, uint8 feedDecimals, uint256 updatedAt)
    {
        (
            ,
            answer,
            ,
            updatedAt,

        ) = dataFeed.latestRoundData();

        if (answer <= 0) revert InvalidPrice();
        if (updatedAt == 0 || updatedAt > block.timestamp) {
            revert InvalidTimestamp();
        }
        if (block.timestamp - updatedAt > maxAge) revert StalePrice();

        feedDecimals = dataFeed.decimals();
    }
}
```

The function returns the raw answer rather than assuming a fixed scale. For example, an answer of `250000000000` with 8 decimals represents `2500.00000000`; do not cast negative answers to unsigned values or assume every feed uses 8 decimals. `answeredInRound` is deprecated in the current interface and is not used as a freshness check.

## 🧪 Step 3: Test Fresh and Stale Answers Locally

These test-only contracts imitate the two interface functions used by the reader. They let Forge exercise the checks without connecting to a live oracle.

```solidity filename="MockFeed.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockFeed {
    int256 private immutable answer;
    uint256 private immutable updatedAt;

    constructor(int256 initialAnswer, uint256 timestamp) {
        answer = initialAnswer;
        updatedAt = timestamp;
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 currentAnswer,
            uint256 startedAt,
            uint256 lastUpdatedAt,
            uint80 answeredInRound
        )
    {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}
```

Place the mock in `test/MockFeed.sol` and the following test in `test/EthUsdReader.t.sol`. The first test checks the exact answer and scale. The second sets the mock timestamp far enough in the past to exceed the reader's one-hour policy.

```solidity filename="EthUsdReader.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EthUsdReader} from "../src/EthUsdReader.sol";
import {MockFeed} from "./MockFeed.sol";

contract EthUsdReaderTest is Test {
    function testReadPriceReturnsAnswerAndDecimals() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(250_000_000_000, block.timestamp);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);

        (int256 answer, uint8 feedDecimals, uint256 updatedAt) = reader.readPrice();

        assertEq(answer, int256(250_000_000_000));
        assertEq(feedDecimals, uint8(8));
        assertEq(updatedAt, uint256(10_000));
    }

    function testRejectsStaleAnswer() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(250_000_000_000, 2_800);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);

        vm.expectRevert(EthUsdReader.StalePrice.selector);
        reader.readPrice();
    }

    function testAcceptsAnswerAtMaxAge() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(1, 6_400);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);
        reader.readPrice();
    }

    function testRejectsNonPositiveAnswer() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(0, block.timestamp);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);
        vm.expectRevert(EthUsdReader.InvalidPrice.selector);
        reader.readPrice();
    }

    function testRejectsInvalidTimestamps() public {
        vm.warp(10_000);
        MockFeed missing = new MockFeed(1, 0);
        MockFeed future = new MockFeed(1, 10_001);
        EthUsdReader missingReader = new EthUsdReader(address(missing), 3_600);
        EthUsdReader futureReader = new EthUsdReader(address(future), 3_600);
        vm.expectRevert(EthUsdReader.InvalidTimestamp.selector);
        missingReader.readPrice();
        vm.expectRevert(EthUsdReader.InvalidTimestamp.selector);
        futureReader.readPrice();
    }
}
```

Run the build and tests:

```bash
forge build
forge test
```

The build should compile the Chainlink interface import, and all five reader tests should pass. The exact maximum age is accepted; a greater age is stale. If the stale-answer test unexpectedly succeeds, check that its timestamp and `maxAgeSeconds` differ by more than the configured limit. These mocks do not validate a live feed, its market data, or network availability.

## ▶️ Step 4: Select and Read the Intended Network Feed

Before deployment, look up the exact pair and proxy address for the target network in Chainlink's [Price Feed Addresses](https://docs.chain.link/data-feeds/price-feeds/addresses) directory. The constructor accepts any contract address with the expected interface; it does not validate the feed pair, so verify the proxy and its description independently. Set the address and RPC URL from trusted configuration; do not copy an address from a different chain or treat an example address as universal.

After importing a Foundry keystore account called `deployer`, deploy to a test network such as Sepolia:

```bash
forge create src/EthUsdReader.sol:EthUsdReader \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --account deployer \
  --broadcast \
  --constructor-args "$ETH_USD_FEED_PROXY" 3600
```

Without `--broadcast`, `forge create` performs a dry run and does not deploy the contract. After the broadcast is confirmed, set `READER_ADDRESS` to the deployed address, then make a read-only call:

```bash
cast call "$READER_ADDRESS" \
  "readPrice()(int256,uint8,uint256)" \
  --rpc-url "$SEPOLIA_RPC_URL"
```

The result should contain the raw answer, feed decimals, and update timestamp. Interpret them together; a raw integer alone is not a human-readable USD value. The one-hour example threshold is an application policy, not a universal Chainlink setting. Choose a limit based on the selected feed's heartbeat, deviation behavior, and the risk of your use case.

:::warning
This sample does not implement an L2 Sequencer Uptime check. Do not use it for risk-sensitive L2 decisions until you check the network's Sequencer Uptime Feed and recovery grace period before reading the price. Add application-specific minimum and maximum price bounds where appropriate, and test the failure cases on a fork or against suitable mocks.
:::

---

## 🏁 Conclusion

The reader now uses a feed proxy, preserves the feed's decimal scale, and rejects non-positive, invalid-time, and stale answers. Before a production deployment, verify the network and feed pair, tune freshness and price bounds to the product's risk, add the L2 sequencer check when required, and obtain an independent contract review.
