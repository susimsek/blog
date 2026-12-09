---
title: 'Blockchain and the EVM: How Smart Contracts Work'
publishedDate: '2026-08-16'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Learn how blocks, transactions, accounts, the EVM, bytecode, ABI, and gas fit together, then compile and run a small Solidity contract safely in Remix.'
thumbnail: '/images/blockchain-evm-smart-contracts-introduction-thumbnail.webp'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'evm'
    name: 'EVM'
    color: 'cyan'
---

A smart contract is a program whose execution and persistent data are managed by a blockchain network. This tutorial explains how transactions change shared state, what the Ethereum Virtual Machine (EVM) executes, and where wallets fit, then runs a small contract without real funds.

## 🌟 Overview

For smart-contract development, think of Ethereum as a replicated state machine. Its state contains accounts, balances, nonces, code, and contract storage. Applying valid transactions in block order moves that state forward. Blocks group transactions and commit to a resulting state root, not a readable copy of all account data.

The EVM defines how contract bytecode changes state. Nodes applying the same transaction to the same prior state under the same rules should reach the same result. See Ethereum's [block](https://ethereum.org/developers/docs/blocks/), [transaction](https://ethereum.org/developers/docs/transactions/), and [EVM](https://ethereum.org/developers/docs/evm/) guides.

Solidity is a high-level language for EVM programs. Its compiler produces deployable EVM bytecode and an ABI describing how callers encode inputs and decode outputs. Solidity also targets other EVM-compatible networks, not every blockchain.

## 📋 Prerequisites

- A modern browser and internet access to use [Remix](https://remix.ethereum.org/).
- No wallet, cryptocurrency, command-line tools, or paid network access is needed for this exercise.
- Basic familiarity with variables and functions helps, but is not required.

:::warning
Use Remix's built-in JavaScript VM, a local browser environment rather than Ethereum mainnet. Never enter a recovery phrase or private key into an unfamiliar website.
:::

## 🛠️ Step 1: Model Blocks, Transactions, and State

Suppose the shared state contains a counter set to `0`. Changing it to `1` on public Ethereum requires a signed transaction. A node checks it under network rules; once included and executed in a block, the resulting state is shared with other participants.

Transaction order matters: transitions update balances, nonces, and contract storage. Blocks record order and cryptographic commitments. Hash links and consensus make history difficult, not impossible, to rewrite: recent blocks can reorganize and protocol changes can alter rules. Wait for suitable confirmation instead of treating a new transaction as irreversible.

## 🛠️ Step 2: Separate Accounts, Wallets, RPC, and Networks

In the traditional account model, an externally owned account (EOA) is controlled by a private key and can sign transactions. A contract account has code and persistent storage at its address; another account must call it. A contract cannot independently submit a transaction.

A wallet helps manage keys, review requests, and sign transactions; it does not execute contracts for the network. An RPC endpoint is a node/provider API for reading chain data or submitting signed transactions. The network is the nodes and protocol rules that validate and execute state changes. The wallet signs, RPC relays, and the network processes.

For a write, a transaction names the contract and includes encoded call data. A read can instead be simulated against a selected state without publishing a transaction or changing it.

## 🛠️ Step 3: See What Solidity Compiles To

The EVM does not execute Solidity source. The compiler emits creation bytecode, deployed runtime bytecode, and build information such as the ABI. Deployment runs the creation code, which returns the runtime code stored at the new address; later calls execute that code.

The Application Binary Interface (ABI) is the schema for encoding and decoding calls. `setNumber(42)`, for example, becomes a function selector and encoded argument. The ABI helps clients construct and interpret calls; it is not executable code. See Solidity's [smart-contract introduction](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html) and [ABI specification](https://docs.soliditylang.org/en/latest/abi-spec.html).

## 🛠️ Step 4: Write a Small Solidity Contract

In Remix, create `Counter.sol`. It stores a number, exposes a generated getter, and emits an event after writes.

```solidity filename="Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;

    event NumberChanged(uint256 newNumber, address indexed changedBy);

    function setNumber(uint256 newNumber) external {
        number = newNumber;
        emit NumberChanged(newNumber, msg.sender);
    }

    function increment() external {
        number += 1;
        emit NumberChanged(number, msg.sender);
    }
}
```

`uint256` is an unsigned 256-bit integer. The `public` state variable gets an automatic `number` getter; both `external` functions can be called from outside. `msg.sender` identifies the caller. There is no access control here, so anyone can change the counter; use this only as a demo.

## 🧪 Step 5: Compile, Deploy, and Verify in Remix

In Remix's Solidity Compiler panel, select a compiler compatible with `^0.8.20` and compile `Counter.sol`. On success, open Deploy & Run, choose Remix VM, select `Counter`, and click Deploy. This creates a local instance without mainnet or real ETH. See Remix's [Deploy & Run guide](https://remix-ide.readthedocs.io/en/latest/run.html).

Call `number`; it should return `0`. Click `increment`, then call `number` again: the transaction should succeed and return `1`. Call `setNumber` with `42`; the getter should return `42`, and the log should show `NumberChanged`.

## 🛠️ Step 6: Connect the Example to Gas and Read Calls

`increment` and `setNumber` change persistent storage, so on a public network they are transactions that consume gas. Gas measures EVM work; the sender pays according to gas used and network fee rules, within a chosen gas limit. Deployment also consumes gas because code is created and stored.

The `number` getter uses a read call: it creates no transaction and charges no on-chain transaction fee, though an RPC provider may limit requests. If a write reverts, contract changes roll back, but an included failed transaction can still consume gas. See Ethereum's [gas guide](https://ethereum.org/developers/docs/gas/) and [interaction guide](https://ethereum.org/developers/docs/smart-contracts/interacting/).

---

## 🏁 Conclusion

Blocks order transactions, transactions change shared state, and EVM bytecode defines contract execution. Solidity, ABI, wallets, and RPC endpoints provide the authoring and interaction layers. Before handling valuable assets, add tests proving unauthorized callers cannot change protected state.
