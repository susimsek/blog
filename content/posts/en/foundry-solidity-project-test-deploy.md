---
title: 'Start a Solidity Project with Foundry: Test and Deploy'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Create a Solidity project with Foundry, write unit and fuzz tests, run Anvil locally, and deploy a small contract without exposing a private key.'
thumbnail: '/images/foundry-solidity-project-test-deploy-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'foundry'
    name: 'Foundry'
    color: 'cyan'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

Writing a contract is only one part of a Solidity project. You also need a repeatable build, tests that check both known cases and a range of inputs, and a deployment path that does not put keys at risk. This tutorial uses Foundry to build that workflow around a small counter contract.

## 🌟 Overview

You will initialize a Forge project, compile a contract, add one unit test and one fuzz test, then deploy the same contract to a local Anvil chain with a Solidity script. Forge compiles and runs the tests; Anvil provides an isolated local Ethereum node. No public network, funded wallet, or private key is needed for the exercise.

## 📋 Prerequisites

- A terminal on macOS, Linux, or Windows with WSL.
- Foundry installed. Follow the [official installation guide](https://www.getfoundry.sh/introduction/installation) and confirm `forge --version` and `anvil --version` work.
- Basic familiarity with Solidity functions and unsigned integers.
- Internet access for the initial compiler and dependency downloads.

## 🛠️ Step 1: Initialize a Forge Project

Create a project in a new directory. `forge init` scaffolds the standard `src/`, `test/`, and `script/` directories, a `foundry.toml` configuration, and the Forge Standard Library dependency. The default template may include its own Counter example; the next steps replace the relevant source and test files.

```bash
forge init foundry-counter
cd foundry-counter
```

Run the initial build once to check that the generated project and compiler setup work:

```bash
forge build
```

The expected result is `Compiler run successful!`. The first build may download the Solidity compiler selected by the project configuration. Read the generated `foundry.toml` before changing compiler settings; the pragma in each Solidity file must permit the configured compiler version. See the [Foundry project setup guide](https://www.getfoundry.sh/projects) and the [Solidity contract introduction](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html).

## 🛠️ Step 2: Write a Small Contract

Replace `src/Counter.sol` with a state variable, a setter, and an increment function. The public state variable gives the compiler a read-only getter named `number`; changing it still requires a transaction through a function.

```solidity filename="src/Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;

    function setNumber(uint256 newNumber) public {
        number = newNumber;
    }

    function increment() public {
        number += 1;
    }
}
```

This contract is intentionally small so the test behavior is easy to see. It is not an access-controlled counter: anyone can change its value. Do not treat the example as a template for contracts that hold funds or enforce ownership.

## 🧪 Step 3: Add a Unit Test and a Fuzz Test

Replace `test/Counter.t.sol`. Foundry discovers test functions by their `test` prefix. `setUp` runs before each test, so both tests start with a fresh contract. The first test checks a specific expected transition; the second lets Forge supply many `uint256` values to check the setter and getter together.

```solidity filename="test/Counter.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Counter} from "../src/Counter.sol";

contract CounterTest is Test {
    Counter internal counter;

    function setUp() public {
        counter = new Counter();
    }

    function test_Increment() public {
        counter.increment();
        assertEq(counter.number(), 1);
    }

    function testFuzz_SetNumber(uint256 value) public {
        counter.setNumber(value);
        assertEq(counter.number(), value);
    }
}
```

Run the suite:

```bash
forge test
```

Expect two passing tests. The fuzz test runs with generated values (256 runs by default in the standard configuration); a failure reports a counterexample that you can reproduce. Fuzzing increases input coverage, but it does not prove that a contract is secure or correct for every possible interaction. The [Foundry testing guide](https://www.getfoundry.sh/forge/testing) explains test discovery, assertions, fuzzing, and configuration.

## ▶️ Step 4: Start an Isolated Anvil Chain

In a second terminal, start Anvil and leave it running while you deploy. It listens locally and creates prefunded development accounts. Use an account address printed by Anvil in the next step; an address is public, unlike the corresponding private key.

```bash
anvil
```

The node should report that it is listening on `127.0.0.1:8545` and list development accounts. Treat every default Anvil key as public test data. Never reuse it on a testnet or mainnet, and do not paste the startup output into a public log. See the [Anvil documentation](https://www.getfoundry.sh/anvil).

## 🛠️ Step 5: Create a Deployment Script

Add `script/Deploy.s.sol`. `vm.startBroadcast()` marks contract creation and subsequent eligible calls for broadcast; `vm.stopBroadcast()` ends that scope. The script does not embed a key or select a production signer.

```solidity filename="script/Deploy.s.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {Counter} from "../src/Counter.sol";

contract DeployCounter is Script {
    function run() external {
        vm.startBroadcast();
        Counter counter = new Counter();
        vm.stopBroadcast();

        console.log("Counter deployed at:", address(counter));
    }
}
```

The script can first be simulated without `--broadcast`. For a local broadcast, set `ANVIL_ADDRESS` to an account address shown in the Anvil terminal, then use the unlocked local node to sign the transaction:

```bash
export ANVIL_ADDRESS=0xYourAnvilAccountAddress
forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8545 \
  --broadcast \
  --unlocked \
  --sender "$ANVIL_ADDRESS"
```

Forge should report a successful transaction and the deployed contract address. `--unlocked` delegates signing to the RPC node, so this is appropriate only for the local Anvil instance that you control. Do not point this command at a public RPC endpoint. Foundry documents the [script lifecycle and broadcast options](https://www.getfoundry.sh/forge/scripting) and a [deployment workflow](https://www.getfoundry.sh/guides/deploying-contracts).

For a public testnet, first simulate against the intended network and inspect the chain and deployment parameters. Use a Foundry encrypted keystore alias or a hardware wallet rather than a raw key in a command, source file, or committed `.env` file. For example, after configuring the RPC URL securely and importing a keystore account named `deployer`, the broadcast form is:

```bash
forge script script/Deploy.s.sol \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --broadcast \
  --account deployer
```

This is a separate network workflow; it is not needed to complete the Anvil tutorial. Foundry's [secrets guidance](https://www.getfoundry.sh/guides/encrypted-env) covers environment references and encrypted keystores.

## 🧪 Step 6: Verify the Build and Deployment

Keep the test/build terminal separate from Anvil and rerun both checks after adding the script:

```bash
forge build
forge test
```

The build should succeed and the suite should still show two passing tests. The Anvil terminal should show a mined transaction after the script broadcasts. Record the address printed by Forge; it identifies this local deployment only and will not exist on another network. When you finish, stop Anvil with `Ctrl+C` in its terminal. Its in-memory chain state is discarded unless you explicitly configure state persistence.

---

## 🏁 Conclusion

This project now has a repeatable compile-test-deploy loop: Forge builds the Solidity sources, unit and fuzz tests exercise behavior, and a script deploys the contract to an isolated Anvil node without exposing a key. Before a public deployment, add access control and contract-specific security tests, review the simulated transactions, verify the target chain, and use a dedicated keystore or hardware wallet.
