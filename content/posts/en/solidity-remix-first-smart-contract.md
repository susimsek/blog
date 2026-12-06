---
title: 'Your First Solidity Contract: Write and Deploy with Remix'
publishedDate: '2026-08-15'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Write a small Solidity counter, compile it in Remix, deploy it to the Remix VM, and verify how read calls and state-changing transactions differ.'
thumbnail: '/images/solidity-remix-first-smart-contract-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'remix'
    name: 'Remix'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

You do not need to install a compiler or connect a wallet to write your first smart contract. In this tutorial, you will use Remix in a browser to build a counter, compile it, deploy it to a simulated blockchain, and watch its state change.

## 🌟 Overview

The contract has one `uint256` state variable named `count` and one function, `increment`. Solidity initializes an unassigned integer state variable to zero. Because `count` is `public`, Solidity also generates a getter, so Remix can read its value without an additional function. Calling `increment` changes stored state and therefore runs as a transaction in the VM. The [Solidity introduction](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html) explains the same state-variable and getter concepts.

The goal is to understand the complete first workflow, not to build a production counter. Remix's [create-and-deploy guide](https://remix-ide.readthedocs.io/en/latest/create_deploy.html) follows the same progression from a source file to a deployed VM instance.

## 📋 Prerequisites

- A modern browser with internet access. Open [Remix IDE](https://remix.ethereum.org/); no local Solidity installation is required.
- A text editor is optional because Remix includes a source editor.
- Basic familiarity with code files, functions, and numbers is helpful. No wallet, testnet tokens, or blockchain account is needed for this exercise.

## 🛠️ Step 1: Create a Solidity File

In Remix, use the File Explorer to create a file named `Counter.sol`. Remix's panel names and layout can evolve, but the File Explorer, Solidity Compiler, and Deploy & Run Transactions tools are the parts needed for this workflow. Make sure `Counter.sol` is the active editor file before compiling.

## 🛠️ Step 2: Write the Counter

Paste this complete contract into `Counter.sol`:

```solidity filename="Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract Counter {
    uint256 public count;

    function increment() external {
        count += 1;
    }
}
```

The SPDX line labels the source's license; it does not grant permissions by itself. The `pragma` declares the compiler versions this source accepts. Here, `^0.8.24` allows Solidity 0.8.24 and later compatible 0.8.x releases, but excludes 0.9.0 and above. It does not install or select a compiler. The [Solidity version pragma documentation](https://docs.soliditylang.org/en/latest/layout-of-source-files.html#version-pragma) describes this compatibility check.

`uint256` is an unsigned 256-bit integer. `public` exposes a generated read function for `count`. `external` means `increment` is called from outside this contract in this example. The function adds one to persistent contract state; in Solidity 0.8 and later, arithmetic overflow reverts by default rather than silently wrapping.

## 🛠️ Step 3: Select a Compatible Compiler and Compile

Open Remix's Solidity Compiler tool. In its compiler-version selector, choose 0.8.24 or another available 0.8.x compiler that satisfies the pragma. For repeatable results, record the exact compiler version you selected; a project can pin an exact version in its pragma when strict reproducibility is required. Select `Counter` if Remix asks which contract to compile, then run compilation. Remix documents the [compiler selector and compile workflow](https://remix-ide.readthedocs.io/en/latest/compile.html).

Successful compilation produces the contract interface and bytecode that deployment needs. Check that the compiler reports no errors and that `Counter` is the selected contract. A warning is not always a compilation failure, but read its message rather than ignoring it. A version mismatch usually means the selected compiler does not satisfy the source's `pragma`.

## 🛠️ Step 4: Deploy to the Remix VM

Open Deploy & Run Transactions and select an environment whose name begins with `Remix VM`. This is Remix's local simulated EVM, not Ethereum mainnet, a public testnet, or another public chain. The environment provides test accounts and simulated balances so you can exercise transactions without a wallet or real funds. Remix's [Deploy & Run documentation](https://remix-ide.readthedocs.io/en/latest/run.html) describes its deployment environments.

Ensure `Counter` is selected and deploy it; this contract has no constructor arguments. The deployment itself is a VM transaction that creates a contract instance. When deployment completes, find that instance in the deployed-contracts area. Its initial `count` value should be `0` because Solidity initializes this integer state variable to its default value.

## 🛠️ Step 5: Read, Write, and Inspect the Result

Use the generated `count` control on the deployed instance to read the current value. It should return `0`. This getter does not modify state, so Remix can execute it as a read call without sending a state-changing transaction.

Now call `increment`. Because it writes to contract storage, Remix submits a transaction to the VM. Wait until the transaction reports success, then read `count` again. The expected result is `1`. Call `increment` a second time and verify that the value becomes `2`. The transaction result lets you distinguish a successful state change from a read that merely returned data.

If the call fails, first check that the contract compiled, the deployed instance is the one selected, and the environment is still a Remix VM. If you deploy a second instance, it starts with its own independent count. Resetting or switching the simulated environment can also discard its local accounts, deployments, and state.

---

## 🏁 Conclusion

You created, compiled, deployed, read, and updated a Solidity contract without leaving the browser. The Remix VM is an isolated learning environment: its address and transactions are not published to a public blockchain, and they do not persist as public-chain state. Before moving funds or deploying to a real network, learn testing and security practices, review the selected chain and wallet carefully, and verify the exact source and compiler settings.
