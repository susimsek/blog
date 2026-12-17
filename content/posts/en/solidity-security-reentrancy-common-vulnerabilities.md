---
title: 'Solidity Security: Reentrancy and Common Smart Contract Vulnerabilities'
publishedDate: '2026-08-09'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build and test a defensive Solidity vault while learning to prevent reentrancy, access-control mistakes, unsafe calls, arithmetic bugs, and denial of service.'
thumbnail: '/images/solidity-security-reentrancy-common-vulnerabilities-thumbnail.webp'
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: security
    name: Security
    color: yellow
  - id: testing
    name: Testing
    color: orange
---

A Solidity contract can compile and still expose funds, privileged actions, or availability to callers. This tutorial builds a small Ether vault and tests defensive patterns with Solidity 0.8.24+ and OpenZeppelin Contracts 5.x.

## 🌟 Overview

You will protect withdrawals with Checks-Effects-Interactions (CEI) and OpenZeppelin's `ReentrancyGuard`, restrict surplus withdrawals to the deployer, and test a receiver that attempts a callback. You will also learn how to review external calls, arithmetic, array access, and loops. These controls reduce known risks; they do not prove that a contract is secure or replace an independent audit.

Treat every external call or Ether transfer as a control handoff: recipient code can run before the call returns. Solidity's [security considerations](https://docs.soliditylang.org/en/latest/security-considerations.html) cover this risk and CEI.

## 📋 Prerequisites

- A recent Solidity compiler (0.8.24 or later) and Foundry installed.
- Basic familiarity with mappings, payable functions, and contract deployment.
- A disposable local project. Do not test experimental contracts with real funds.

Create a project and install OpenZeppelin Contracts. Keep the dependency version recorded in your project so the code can be reproduced.

```bash
forge init vault-security
cd vault-security
forge install OpenZeppelin/openzeppelin-contracts
```

Configure the `@openzeppelin/contracts/` remapping to `lib/openzeppelin-contracts/contracts/` if Foundry did not add it automatically. Put the next contract in `src/CreditVault.sol`.

## 🛠️ Step 1: Implement a Vault with Checks-Effects-Interactions

The vault records each depositor's claim. A withdrawal first validates the amount, then reduces both the user's credit and the total liability, and only then sends Ether. The guard adds defense in depth; it does not replace the state-update ordering.

```solidity filename="CreditVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract CreditVault is ReentrancyGuard {
    mapping(address => uint256) public credit;
    uint256 public totalCredit;
    address public immutable owner;

    error ZeroDeposit();
    error InvalidWithdrawal();
    error Unauthorized(address caller);
    error InsufficientSurplus();
    error InvalidRecipient();
    error TransferFailed();

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized(msg.sender);
        _;
    }

    function deposit() external payable {
        if (msg.value == 0) revert ZeroDeposit();
        credit[msg.sender] += msg.value;
        totalCredit += msg.value;
    }

    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > credit[msg.sender]) revert InvalidWithdrawal();
        credit[msg.sender] -= amount;
        totalCredit -= amount;

        (bool success,) = payable(msg.sender).call{value: amount}("");
        if (!success) revert TransferFailed();
    }

    function sweepSurplus(address payable recipient, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        if (recipient == address(0)) revert InvalidRecipient();
        uint256 surplus = address(this).balance - totalCredit;
        if (amount > surplus) revert InsufficientSurplus();

        (bool success,) = recipient.call{value: amount}("");
        if (!success) revert TransferFailed();
    }
}
```

The code checks `call`'s result; failure reverts the accounting too. Because `call` executes recipient code and forwards gas, it must follow the effects. The surplus check prevents the owner from taking funds owed to depositors.

## 🛠️ Step 2: Recognize and Block a Reentrancy Shape

The vulnerable pattern reads a balance, sends Ether, and clears the balance afterward. A malicious receiver can call `withdraw` again from its `receive` function while the old balance is still visible. If the contract has enough Ether, repeated callbacks can drain other users' deposits too.

```solidity {4-6}
// Vulnerable: state is updated after control is handed to the recipient.
function unsafeWithdraw() external {
    uint256 amount = credit[msg.sender];
    (bool success,) = payable(msg.sender).call{value: amount}("");
    require(success);
    credit[msg.sender] = 0;
}
```

CEI updates the credit first; `nonReentrant` rejects nested calls. OpenZeppelin warns guarded functions cannot call one another; share internal/private logic and guard external entry points. See the [ReentrancyGuard 5.x API](https://docs.openzeppelin.com/contracts/5.x/api/utils#ReentrancyGuard). Calls to tokens, hooks, callbacks, or indirect contracts can also hand over control, so apply CEI after every state-dependent decision.

## 🛠️ Step 3: Make Authorization Explicit

The example uses `msg.sender == owner` for its privileged operation. Never authorize with `tx.origin`: it identifies the original signer, not necessarily the direct caller. A malicious intermediary can exploit that difference to pass an unsafe check.

Test the boundary as well as the owner path: impersonate an unrelated account, call `sweepSurplus`, and expect `CreditVault.Unauthorized`. For legacy `tx.origin` checks, test a relay to ensure it gains no privileges just because the owner initiated the transaction. For multiple roles, use a reviewed system such as OpenZeppelin [`AccessControl`](https://docs.openzeppelin.com/contracts/5.x/access-control) and test grants, revocations, and unauthorized calls. This immutable owner is not a governance model.

## 🧪 Step 4: Test a Callback and Liability Invariant

Add this receiver and test to `test/CreditVault.t.sol`. During payout it attempts a second withdrawal; catching the rejected nested call lets the legitimate withdrawal finish.

```solidity filename="CreditVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CreditVault} from "../src/CreditVault.sol";

contract ReenteringReceiver {
    CreditVault public immutable vault;
    bool public attempted;

    constructor(CreditVault vault_) {
        vault = vault_;
    }

    function deposit() external payable {
        vault.deposit{value: msg.value}();
    }

    function withdrawAll() external {
        vault.withdraw(vault.credit(address(this)));
    }

    receive() external payable {
        if (!attempted) {
            attempted = true;
            (bool success, bytes memory reason) = address(vault).call(
                abi.encodeCall(vault.withdraw, (1 wei))
            );
            require(!success, "reentry was not blocked");
            require(
                keccak256(reason) == keccak256(abi.encodeWithSignature("ReentrancyGuardReentrantCall()")),
                "unexpected reentry error"
            );
        }
    }
}

contract CreditVaultTest is Test {
    CreditVault private vault;

    function setUp() public {
        vault = new CreditVault();
    }

    function test_ReentrantWithdrawalCannotBreakLiabilities() public {
        ReenteringReceiver receiver = new ReenteringReceiver(vault);
        vm.deal(address(this), 1 ether);
        receiver.deposit{value: 1 ether}();
        receiver.withdrawAll();

        assertTrue(receiver.attempted());
        assertEq(address(receiver).balance, 1 ether);
        assertEq(vault.credit(address(receiver)), 0);
        assertEq(vault.totalCredit(), 0);
        assertEq(address(vault).balance, 0);
    }

    function test_RevertWhen_NonOwnerSweeps() public {
        address stranger = address(0xBEEF);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(CreditVault.Unauthorized.selector, stranger));
        vault.sweepSurplus(payable(stranger), 1 wei);
    }
}
```

Run `forge test -vv`. Both tests should pass: the callback checks the exact guard error, while the authorization test matches the custom error and its caller argument. A generic failed callback would not prove the guard ran: CEI alone would also reject this second withdrawal. Foundry's [`expectRevert`](https://getfoundry.sh/reference/cheatcodes/expect-revert) supports matching full revert data. Add fuzzed withdrawal amounts and an invariant requiring `address(vault).balance >= vault.totalCredit()` after arbitrary deposits and withdrawals; see Foundry's [invariant testing guide](https://book.getfoundry.sh/forge/invariant-testing).

## 🛠️ Step 5: Review Arithmetic, Arrays, and External Calls

Solidity 0.8+ reverts on integer overflow and underflow by default; `unchecked` disables that protection. Use it only after proving bounds and measuring a need. Test zero, maximum, and out-of-range values, including excess withdrawals. Expect a revert, not a wrapped balance.

Dynamic-array access is bounds-checked, and `unchecked` does not remove that check; it changes arithmetic overflow behavior. Still validate user indexes and return clear errors. Test zero, the last valid index, and `index == array.length`. See the [Solidity arithmetic documentation](https://docs.soliditylang.org/en/latest/control-structures.html#checked-or-unchecked-arithmetic).

For each external call, assess trust, callbacks, reverts, and unexpected return data. Check low-level call success. For ERC-20s, use a vetted wrapper such as OpenZeppelin `SafeERC20` to handle tokens that return `false` or no data.

## 🛠️ Step 6: Avoid Denial-of-Service Through Unbounded Work

A loop over a growing storage array can exceed the block gas limit. A push-payment loop can fail when one recipient rejects Ether. Prefer pull payments, as in the vault; cap or paginate unavoidable batches and make progress resumable.

Test the maximum batch, empty input, and a recipient that reverts; one recipient must not block others. Gas snapshots reveal growth, but small-data tests cannot prove a loop will remain callable as state grows.

---

## 🏁 Conclusion

The vault combines CEI, a reentrancy guard, explicit caller authorization, checked low-level transfers, and pull-based withdrawals. Keep the liability invariant under fuzzed call sequences, test negative paths for every privileged or external interaction, and review the exact deployed bytecode and configuration before production. This checklist is a starting point, not a security audit.
