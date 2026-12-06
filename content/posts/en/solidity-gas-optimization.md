---
title: 'Solidity Gas Optimization with Foundry'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Reduce avoidable Solidity costs with deliberate storage layout, calldata for read-only inputs, custom errors, and repeatable Foundry measurements.'
thumbnail: '/images/solidity-gas-optimization-thumbnail.webp'
readingTime: '8 min read'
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

Gas optimization is easiest to get wrong when a source-level shortcut is treated as a guaranteed saving. Storage writes, input decoding, compiler settings, and the transaction’s starting state all affect the bill. This tutorial builds a small Ether vault, applies three targeted choices, and gives you a repeatable way to check behavior and compare gas without inventing a universal number.

## 🌟 Overview

You will arrange related state values so they can share a storage slot, accept a read-only address list as `calldata`, and replace revert strings with custom errors. A Foundry test suite will verify deposits, withdrawals, error data, and batched reads. The code is an instructional vault, not an audited production custody contract; use the comparison method on your own workload before adopting any optimization.

Storage is usually the first place to investigate because persistent writes are costly, but packing is not automatically cheaper. Solidity’s documentation explains both the slot-packing rules and the extra read/modify work that a partial-slot update can require in its [storage layout guide](https://docs.soliditylang.org/en/latest/internals/layout_in_storage.html). Treat measurements from your compiler and target chain as the decision point.

## 📋 Prerequisites

- Foundry installed; confirm `forge --version` works. Follow the [official installation guide](https://www.getfoundry.sh/introduction/installation) if needed.
- A terminal and a new, disposable directory for the sample project.
- Basic familiarity with Solidity functions, mappings, and payable calls.
- No wallet, RPC endpoint, or real Ether is needed. Tests run against Foundry’s local test EVM.

## 🛠️ Step 1: Create a Baseline You Can Compare

Start with a clean project so the sample is isolated from unrelated dependencies. `forge init` creates the standard source and test directories and includes Forge Standard Library for assertions and test cheatcodes.

```bash filename="setup.sh"
forge init gas-optimization-lab
cd gas-optimization-lab
```

Before editing, build and test the generated project once. Keep its `foundry.toml` compiler and optimizer configuration for the rest of the exercise. Gas comparisons are only useful when the compiler version, optimizer settings, EVM target, test inputs, and transaction state stay the same. The [Solidity compiler documentation](https://docs.soliditylang.org/en/latest/using-the-compiler.html#optimizer-options) describes optimizer options; the [Foundry project guide](https://www.getfoundry.sh/projects) explains project configuration.

For a meaningful before-and-after result, save a baseline implementation and run the same tests against each version. Change one factor at a time: for example, compare a dynamic `memory` input with `calldata`, then compare a revert string with a custom error. Do not compare two different function workloads and attribute the difference to one keyword.

## 🛠️ Step 2: Pack State That Belongs Together

Solidity lays out value-type state variables in declaration order. Contiguous values smaller than 32 bytes can share a slot when they fit. In the final contract below, `owner` (20 bytes), `paused` (1 byte), and `lastDepositAt` (8 bytes) fit in one 32-byte slot. The mapping has its own anchor slot; its individual entries are addressed by hashing and are not packed alongside these declarations.

The timestamp is deliberately bounded to `uint64`, whose range is ample for Unix timestamps in any practical deployment horizon. Narrowing casts truncate rather than check, so use `uint256` instead if your contract must preserve the full range without that invariant. More importantly, do not shrink a type just to make a diagram look compact. When code updates one packed field while preserving its neighbors, the compiler may need extra masking or read/modify/write work. Packing is most promising when values are accessed together or when it avoids an otherwise separate slot; validate the compiled layout and gas report.

Keep state that changes together near each other, and avoid adding duplicate counters or cached values unless the product needs them. Every additional persistent value creates another invariant to maintain. For upgradeable contracts, changing declaration order or types can also change the storage layout and corrupt compatibility; review the proxy’s storage-layout rules before applying this example.

## 🛠️ Step 3: Keep Read-Only Dynamic Inputs in Calldata

The batched balance lookup accepts an array but never modifies or stores the input. An `external` function can declare that array as `address[] calldata`, so Solidity can decode elements as they are accessed instead of eagerly copying the whole argument into memory. The official [data location reference](https://docs.soliditylang.org/en/latest/types.html#data-location) recommends `calldata` where it fits because it avoids copies and is non-modifiable.

The output array is different: this function creates and returns new values, so its return type is `memory`. `calldata` is not a general replacement for `memory`: use memory when the function needs to construct or mutate an in-memory array, or when another interface requires it. The gain depends on the function body, input length, and compiler. ABI-encoded transaction data also has its own intrinsic cost, so this choice does not make a large list free.

## 🛠️ Step 4: Use Custom Errors and Assemble the Vault

Create `src/GasAwareVault.sol` with the complete contract. Its errors expose structured failure data, while the checked withdrawal follows checks-effects-interactions: it updates the caller’s balance before sending Ether. If the receiver rejects the transfer, the revert restores those state changes. The [Solidity custom errors guide](https://docs.soliditylang.org/en/latest/contracts.html#custom-errors) documents their use with `revert` and `require`.

```solidity filename="GasAwareVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

error Unauthorized();
error VaultPaused();
error ZeroAmount();
error InsufficientBalance(uint256 available, uint256 requested);
error EtherTransferFailed();

contract GasAwareVault {
    address public owner;
    bool public paused;
    uint64 public lastDepositAt;
    mapping(address => uint256) public balances;

    constructor() {
        owner = msg.sender;
    }

    function setPaused(bool value) external {
        if (msg.sender != owner) revert Unauthorized();
        paused = value;
    }

    function deposit() external payable {
        if (paused) revert VaultPaused();
        if (msg.value == 0) revert ZeroAmount();

        balances[msg.sender] += msg.value;
        lastDepositAt = uint64(block.timestamp);
    }

    function balanceOfMany(address[] calldata accounts)
        external
        view
        returns (uint256[] memory amounts)
    {
        amounts = new uint256[](accounts.length);
        for (uint256 i = 0; i < accounts.length; ++i) {
            amounts[i] = balances[accounts[i]];
        }
    }

    function withdraw(uint256 amount) external {
        if (paused) revert VaultPaused();
        if (amount == 0) revert ZeroAmount();

        uint256 available = balances[msg.sender];
        if (amount > available) {
            revert InsufficientBalance(available, amount);
        }

        balances[msg.sender] = available - amount;
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        if (!sent) revert EtherTransferFailed();
    }
}
```

Custom errors typically make revert data more compact than descriptive strings and let clients decode parameters such as the available and requested amounts. They do not make a failing transaction free: a revert still consumes gas. Error data can also be bubbled from another call, so a client should not treat a decoded error as proof of which contract originated it. Avoid putting secrets in error arguments because revert data is visible to callers.

## 🧪 Step 5: Test State Changes and Revert Data

Create `test/GasAwareVault.t.sol` with these focused tests. They check a successful deposit and partial withdrawal, the exact custom-error payload for an oversized withdrawal, and values returned for both funded and empty addresses.

```solidity filename="GasAwareVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {GasAwareVault, InsufficientBalance} from "../src/GasAwareVault.sol";

contract GasAwareVaultTest is Test {
    GasAwareVault internal vault;
    address internal alice = address(0xA11CE);

    function setUp() public {
        vault = new GasAwareVault();
        vm.deal(alice, 10 ether);
    }

    function test_DepositAndWithdrawUpdatesState() public {
        vm.warp(1_700_000_000);
        vm.prank(alice);
        vault.deposit{value: 2 ether}();

        assertEq(vault.balances(alice), 2 ether);
        assertEq(vault.lastDepositAt(), 1_700_000_000);

        vm.prank(alice);
        vault.withdraw(1 ether);
        assertEq(vault.balances(alice), 1 ether);
    }

    function test_RejectsOversizedWithdrawalWithCustomError() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();

        vm.expectRevert(
            abi.encodeWithSelector(InsufficientBalance.selector, 1 ether, 2 ether)
        );
        vm.prank(alice);
        vault.withdraw(2 ether);
    }

    function test_BalanceOfManyReturnsEachBalance() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();

        address[] memory accounts = new address[](2);
        accounts[0] = alice;
        accounts[1] = address(0xB0B);
        uint256[] memory amounts = vault.balanceOfMany(accounts);

        assertEq(amounts[0], 1 ether);
        assertEq(amounts[1], 0);
    }
}
```

## 🧪 Step 6: Compare the Same Workload

Run the build, tests, and gas report from the project directory:

```bash filename="validation.sh"
forge build
forge test --match-contract GasAwareVaultTest --gas-report
```

The build should exit successfully. Forge should report three passing tests; the error test must match `InsufficientBalance(1 ether, 2 ether)`, and the batch test must return `1 ether` and `0`. The gas report records the measured functions for this compiler configuration. Foundry’s [test reference](https://www.getfoundry.sh/forge/reference/test) documents the report option.

Now run the exact same tests and inputs against your saved baseline, then compare the corresponding function rows. Keep compiler and optimizer configuration fixed, and make one change per comparison. Repeat with realistic batch lengths and representative storage states: a first deposit initializes a slot, while later deposits update it, so those calls do not have the same cost. Record the compiler version, optimizer settings, EVM target, and test setup alongside the result. Do not turn one local report into a promised percentage for every chain or transaction.

---

## 🏁 Conclusion

The vault demonstrates three bounded techniques: arrange compatible state fields deliberately, avoid an unnecessary input copy with `calldata`, and encode failures with custom errors. Their value depends on the actual access pattern and build configuration, so keep tests and before-and-after gas reports alongside the code. Before production, add reentrancy and invariant testing, review the storage layout against the deployment model, and obtain an independent security review.
