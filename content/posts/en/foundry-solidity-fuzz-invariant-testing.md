---
title: 'Write Solidity Fuzz and Invariant Tests with Foundry'
publishedDate: '2026-09-20'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Use Forge fuzz tests for input boundaries, then verify a vault’s accounting and solvency across generated deposit and withdrawal sequences.'
thumbnail: '/images/foundry-solidity-fuzz-invariant-testing-thumbnail.webp'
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

A unit test checks a scenario you chose. Fuzzing varies the inputs to one call, while invariant testing explores sequences of calls and checks properties after each call. This tutorial builds both techniques around a small Ether vault.

## 🌟 What You Will Build

The vault will track each depositor's credit and total liabilities. A fuzz test will exercise a deposit-and-withdraw round trip with many amounts. A Foundry invariant suite will send generated action sequences through a handler and check that accounting stays consistent and the contract remains solvent.

```mermaid
flowchart LR
  accTitle: Fuzz and invariant test flows
  accDescr: Fuzz tests exercise deposit and withdrawal with generated amounts. Generated actions pass through a handler to change vault state, whose accounting and solvency are checked as invariants.
  Amounts[Generated amounts] --> Fuzz[Fuzz test]
  Fuzz --> RoundTrip[Deposit and withdraw]
  Actions[Generated actions] --> Handler[Handler]
  Handler --> Vault[Vault state]
  Vault --> Invariant[Check accounting and solvency]
```

## 📋 Prerequisites

- Foundry installed, with a Forge project created using `forge init`.
- Basic Solidity knowledge, including mappings, payable functions, and `require`.
- Familiarity with the difference between an example-based test and a property that must always hold.

## 🛠️ Step 1: Implement a Small Vault

The vault updates its accounting before making an external call. This follows checks-effects-interactions and gives the tests a simple liability total to verify.

```solidity filename="CreditVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract CreditVault {
    mapping(address => uint256) public credit;
    uint256 public totalCredit;

    function deposit() external payable {
        require(msg.value > 0, "deposit is zero");
        credit[msg.sender] += msg.value;
        totalCredit += msg.value;
    }

    function withdraw(uint256 amount) external {
        uint256 available = credit[msg.sender];
        require(amount > 0 && amount <= available, "invalid amount");

        credit[msg.sender] = available - amount;
        totalCredit -= amount;

        (bool sent, ) = msg.sender.call{value: amount}("");
        require(sent, "transfer failed");
    }
}
```

Put the contract in `src/CreditVault.sol`. `totalCredit` represents the vault's recorded obligations, not its raw Ether balance. The balance should be at least that amount; forced Ether can make it larger.

## 🧪 Step 2: Fuzz a Single Transaction Flow

Foundry discovers test functions whose names start with `test`. A parameter on a `testFuzz` function is populated with generated values; `bound` keeps the example within a useful range without discarding most runs.

```solidity filename="CreditVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CreditVault} from "../src/CreditVault.sol";

contract CreditVaultTest is Test {
    CreditVault private vault;

    function setUp() public {
        vault = new CreditVault();
    }

    receive() external payable {}

    function testFuzz_DepositThenWithdraw(uint96 rawAmount) public {
        uint256 amount = bound(uint256(rawAmount), 1, 10 ether);
        vm.deal(address(this), amount);

        vault.deposit{value: amount}();
        assertEq(vault.credit(address(this)), amount);
        assertEq(vault.totalCredit(), amount);

        vault.withdraw(amount);
        assertEq(vault.credit(address(this)), 0);
        assertEq(vault.totalCredit(), 0);
    }
}
```

Run `forge test --match-test testFuzz_DepositThenWithdraw -vv`. The test should pass for generated amounts between 1 wei and 10 ether. If an assertion fails, Forge reports a counterexample that can be replayed and added as a regression case. See the [Foundry testing guide](https://getfoundry.sh/forge/tests) for test discovery and fuzzing behavior.

## 🛠️ Step 3: Route Generated Actions Through a Handler

An invariant test needs valid sequences, not arbitrary calls that mostly revert. The handler below limits deposits and withdrawals, keeps the vault funded, and tracks expected totals as ghost state used only by the test.

```solidity filename="CreditVault.t.sol"
contract CreditVaultHandler is Test {
    CreditVault public immutable vault;
    uint256 public ghostDeposits;
    uint256 public ghostWithdrawals;

    constructor(CreditVault vault_) {
        vault = vault_;
    }

    receive() external payable {}

    function deposit(uint256 rawAmount) external {
        uint256 available = address(this).balance;
        if (available == 0) return;

        uint256 limit = available < 1 ether ? available : 1 ether;
        uint256 amount = bound(rawAmount, 1, limit);
        vault.deposit{value: amount}();
        ghostDeposits += amount;
    }

    function withdraw(uint256 rawAmount) external {
        uint256 available = vault.credit(address(this));
        if (available == 0) return;

        uint256 amount = bound(rawAmount, 1, available);
        vault.withdraw(amount);
        ghostWithdrawals += amount;
    }
}
```

Add the handler below `CreditVaultTest` in the same test file. The invariant test funds it once; deposits are capped by its remaining balance and withdrawals replenish that balance. An action with no available funds or credit does nothing. The handler is the only depositor in this model, so the test does not cover interactions among multiple depositors.

## 🧪 Step 4: Assert Invariants Across Call Sequences

Foundry invariant functions use the `invariant_` prefix. Targeting the handler restricts generated calls to its public actions, while the assertions compare contract state with the independently tracked history.

```solidity filename="CreditVault.t.sol"
contract CreditVaultInvariantTest is Test {
    CreditVault private vault;
    CreditVaultHandler private handler;

    function setUp() public {
        vault = new CreditVault();
        handler = new CreditVaultHandler(vault);
        vm.deal(address(handler), 1_000 ether);

        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = CreditVaultHandler.deposit.selector;
        selectors[1] = CreditVaultHandler.withdraw.selector;
        targetSelector(
            FuzzSelector({addr: address(handler), selectors: selectors})
        );
    }

    function invariant_AccountingMatchesActions() public view {
        assertEq(
            vault.totalCredit(),
            handler.ghostDeposits() - handler.ghostWithdrawals()
        );
    }

    function invariant_VaultCoversLiabilities() public view {
        assertGe(address(vault).balance, vault.totalCredit());
    }
}
```

Run `FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-contract CreditVaultInvariantTest -vv`. Forge generates call sequences using the handler's selected functions and checks the properties after each call. Each invariant has its own campaign, so the two functions do not share a generated sequence. Failing on handler reverts prevents an unexpected revert from silently reducing coverage; inspect the call counts and no-op cases as well. A failing run includes a sequence to reproduce the issue. The [invariant testing guide](https://getfoundry.sh/forge/invariant-testing) explains handler targeting and sequence-based checks.

## 🛠️ Step 5: Make Failures Useful

Keep handlers narrow enough that generated calls represent meaningful user behavior. Add separate handlers or invariants for access control, fees, pause states, and interactions with other contracts rather than hiding unrelated behavior in one large test.

When a run fails, preserve its minimized reproduction, fix the contract or the property, and rerun both the focused test and the full suite with `forge test`. Review the generated action sequence before changing a bound: a bound should model a real contract constraint, not make a failing case disappear.

---

## 🏁 Conclusion

Forge fuzz tests explore individual input ranges, while handler-driven invariant tests check accounting across sequences of actions. Before production, add invariants for every critical liability and authorization boundary, retain all discovered counterexamples as regressions, and commission an independent contract review.
