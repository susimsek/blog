---
title: 'Solidity Fundamentals: Types and Functions'
publishedDate: '2026-08-14'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Learn Solidity value types, state and local variables, function visibility and mutability, plus storage, memory, and calldata by deploying a small contract in Remix.'
thumbnail: '/images/solidity-types-variables-functions-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

Solidity contracts look like ordinary programs, but their state can persist on a blockchain and their functions can be called by other accounts. This tutorial introduces the types and function rules you need to read a small contract, then verifies its behavior in Remix's local virtual machine.

## 🌟 What You Will Learn

You will distinguish persistent state from temporary local values; use `uint256`, `bool`, `address`, and `string`; and understand what visibility and mutability do. You will also see why reference types need a data location. The example uses a short owner check to demonstrate authorization, because a `public` function or variable is not protected merely by being public.

Solidity classifies types as value or reference types. Integers, booleans, and addresses are value types: assigning one copies its value. Strings, arrays, and structs are reference types and need a data location when declared in a function. The [Solidity types reference](https://docs.soliditylang.org/en/latest/types.html) documents the type system and locations.

## 📋 Prerequisites

- A browser with access to [Remix](https://remix.ethereum.org/); no wallet, funds, or local compiler is needed.
- Basic familiarity with variables and functions in a programming language.
- Use the built-in Remix VM for this exercise. It is a local simulation, not Ethereum mainnet or a public test network.

## 🛠️ Step 1: Recognize the Basic Types

`uint256` is an unsigned 256-bit integer; `uint` is its alias. Solidity 0.8 and later checks ordinary integer arithmetic for overflow and reverts if a result cannot fit. `bool` stores `true` or `false`. An `address` holds a 20-byte account or contract address; `address payable` provides the `transfer` and `send` members, while a low-level `call{value: ...}` can also send Ether. A `string` represents text but has no direct character indexing or runtime UTF-8 validation. Convert it to `bytes` for byte-level operations.

State variables are declared in the contract body and persist as contract state. A local variable is declared inside a function and exists only while that call executes. Local value types do not persist after the call. Solidity's rules for reference types also depend on whether the data is in persistent storage or temporary call data, which the next step covers.

## 🛠️ Step 2: Choose Visibility, Mutability, and Data Location

Visibility describes where a member can be called, not who is authorized. `public` functions can be called externally and internally; a `public` state variable gets an automatic read function. `external` functions are called from outside. `internal` members are available to the contract and derived contracts; `private` members only to their defining contract. Neither keyword hides on-chain data: never store passwords, private keys, or confidential text on a public chain. See Solidity's [visibility and getters documentation](https://docs.soliditylang.org/en/latest/contracts.html#visibility-and-getters).

Mutability describes interaction with state. `view` can read but not change persistent state; `pure` can neither read nor change it. `payable` permits Ether, while functions without a mutability keyword are non-payable. None of these keywords grants caller permissions. Data locations answer a different question:

- `storage` refers to persistent contract state. Updating a storage value persists the change.
- `memory` is temporary and mutable for the duration of a call. Returning a string uses `memory` as its return location.
- `calldata` is temporary, read-only input data. It is suitable for an external function's string or array parameter and avoids allowing the function to mutate that input.

These locations apply to reference types such as strings, arrays, and structs, not `uint256` or `bool`. Assigning a `calldata` string to state copies it into storage. See the official [data location guide](https://docs.soliditylang.org/en/latest/types.html#data-location).

## 🛠️ Step 3: Write a Small Contract

Create `SolidityBasics.sol` in Remix and paste this complete example. It stores a message and a counter. The owner check protects only message updates; incrementing the counter is intentionally permissionless.

```solidity filename="SolidityBasics.sol" {18}
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SolidityBasics {
    uint256 public count;
    bool public isActive = true;
    address public owner;
    string private message;

    event MessageChanged(address indexed caller, string newMessage);

    constructor(string memory initialMessage) {
        owner = msg.sender;
        message = initialMessage;
    }

    function updateMessage(string calldata nextMessage) external {
        require(msg.sender == owner, "Not owner");
        message = nextMessage;
        emit MessageChanged(msg.sender, nextMessage);
    }

    function readMessage() external view returns (string memory) {
        return message;
    }

    function incrementBy(uint256 amount) external returns (uint256) {
        uint256 nextCount = count + amount;
        count = nextCount;
        return nextCount;
    }

    function previewIncrement(uint256 amount) external view returns (uint256) {
        return count + amount;
    }
}
```

`count`, `isActive`, `owner`, and `message` are state variables; `nextCount` is local. The constructor receives a memory string, while `updateMessage` accepts read-only calldata and copies it to storage. `readMessage` returns a memory copy. The counter functions demonstrate a state-changing return and a read-only `view` call. Anyone can call `incrementBy`; `updateMessage` checks `msg.sender` first.

## 🛠️ Step 4: Compile and Deploy in Remix

Open the [Remix create-and-deploy guide](https://remix-ide.readthedocs.io/en/latest/create_deploy.html) alongside the editor if needed.

1. Select a compiler compatible with `^0.8.24` and compile the file. `SolidityBasics` should appear without errors.
2. Open Deploy & Run, select a `Remix VM` environment, and choose `SolidityBasics` as the contract.
3. Enter `Hello, Solidity!` as the constructor's string argument and click Deploy. The deployed contract should appear in the deployed-contracts panel.

The Remix VM runs a disposable simulated blockchain in the browser. For this lesson, leave the environment on Remix VM and do not connect a wallet or send a transaction to a public chain. Remix's [Deploy & Run documentation](https://remix-ide.readthedocs.io/en/latest/run.html) explains the environment and contract interaction controls.

## 🧪 Step 5: Verify Calls, Returns, and Authorization

Expand the deployed instance and check the results in this order:

1. Call `owner`; it should return the deploying account. The generated `count` getter should return `0`, `isActive` should return `true`, and `readMessage` should return `Hello, Solidity!`.
2. Submit `3` to `incrementBy`. Remix should show `3`; calling `count` again should also return `3`.
3. Call `previewIncrement` with `2`. It should return `5` without changing `count`. Remix can evaluate this `view` call without a state-changing transaction.
4. As the deploying account, call `updateMessage` with `Variables are state` and verify it via `readMessage`. Switch Remix VM accounts and try again: the call should revert with `Not owner`, leaving the message unchanged.

Visibility is not access control: `public` exposes the getter but does not allow direct assignment to `count`; `external` exposes a function without limiting its callers. Authorization needs an explicit check. For production, consider [OpenZeppelin Contracts access control](https://docs.openzeppelin.com/contracts/5.x/access-control) and test every privileged path.

---

## 🏁 Conclusion

You have used value types, persistent state, local variables, function visibility and mutability, and the `storage`/`memory`/`calldata` distinction in one deployable example. Next, add tests for authorized and unauthorized callers before extending the contract; never treat `private` as secrecy, and get a security review before handling real assets.
