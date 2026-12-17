---
title: 'Access Control in Solidity: Build a Safer Escrow Contract'
publishedDate: '2026-08-11'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build and test a buyer-seller ETH escrow with explicit roles, guarded state transitions, refund approval, and checks-effects-interactions.'
thumbnail: '/images/solidity-access-control-escrow-thumbnail.webp'
readingTime: '4 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

An escrow contract holds a buyer’s payment until the agreed outcome is clear. The hard part is not storing ETH; it is deciding who may move it, when a transition is valid, and what happens if the recipient rejects payment. This tutorial builds a deliberately small, single-deal escrow and tests those boundaries.

## 🌟 Overview: Model the Deal as a State Machine

The buyer is the account that deploys the contract, and the seller is supplied at deployment. The buyer deposits one exact amount, then can either release it to the seller or request a refund. A refund request does not move money: the seller must approve it. The buyer may cancel the request and return the deal to the funded state. These rules avoid an administrator who can arbitrarily take either party’s funds, but they do not resolve a disagreement about whether the seller delivered.

The contract follows checks-effects-interactions: it verifies the caller and state, records the terminal state, and only then calls the recipient. If the low-level ETH call fails, a custom error reverts the whole transaction, including the state update and event. Solidity’s [security considerations](https://docs.soliditylang.org/en/latest/security-considerations.html) explain why external calls can hand over control; its [safe remote purchase example](https://docs.soliditylang.org/en/latest/solidity-by-example.html#safe-remote-purchase) is a useful comparison.

## 📋 Prerequisites

- Basic familiarity with Solidity functions, addresses, payable calls, and transactions.
- Solidity 0.8.24 or a compatible compiler, plus [Foundry](https://getfoundry.sh/).
- A local test environment. Do not deploy this tutorial contract with real funds.

## 🛠️ Step 1: Create the Contract and Define Its Parties

Create `src/SimpleEscrow.sol`. The constructor binds the buyer to `msg.sender`, rejects a zero or identical seller, and fixes the amount. The state enum makes valid transitions explicit instead of relying on loosely related booleans.

```solidity filename="SimpleEscrow.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SimpleEscrow {
    enum State { AwaitingDeposit, Funded, RefundRequested, Released, Refunded }

    address payable public immutable buyer;
    address payable public immutable seller;
    uint256 public immutable amount;
    State public state = State.AwaitingDeposit;

    error Unauthorized();
    error InvalidParty();
    error InvalidAmount();
    error InvalidState(State current, State expected);
    error IncorrectDeposit(uint256 sent, uint256 expected);
    error EtherTransferFailed(address recipient, uint256 value);

    event Deposited(address indexed buyer, uint256 amount);
    event RefundRequested(address indexed buyer);
    event RefundRequestCancelled(address indexed buyer);
    event Released(address indexed buyer, address indexed seller, uint256 amount);
    event Refunded(address indexed buyer, address indexed seller, uint256 amount);

    modifier onlyBuyer() {
        if (msg.sender != buyer) revert Unauthorized();
        _;
    }

    modifier onlySeller() {
        if (msg.sender != seller) revert Unauthorized();
        _;
    }

    modifier inState(State expected) {
        if (state != expected) revert InvalidState(state, expected);
        _;
    }

    constructor(address payable seller_, uint256 amount_) {
        if (seller_ == address(0) || seller_ == payable(msg.sender)) revert InvalidParty();
        if (amount_ == 0) revert InvalidAmount();
        buyer = payable(msg.sender);
        seller = seller_;
        amount = amount_;
    }

    function deposit() external payable onlyBuyer inState(State.AwaitingDeposit) {
        if (msg.value != amount) revert IncorrectDeposit(msg.value, amount);
        state = State.Funded;
        emit Deposited(buyer, amount);
    }

    function requestRefund() external onlyBuyer inState(State.Funded) {
        state = State.RefundRequested;
        emit RefundRequested(buyer);
    }

    function cancelRefundRequest() external onlyBuyer inState(State.RefundRequested) {
        state = State.Funded;
        emit RefundRequestCancelled(buyer);
    }

    function release() external onlyBuyer inState(State.Funded) {
        state = State.Released;
        emit Released(buyer, seller, amount);
        _send(seller);
    }

    function approveRefund() external onlySeller inState(State.RefundRequested) {
        state = State.Refunded;
        emit Refunded(buyer, seller, amount);
        _send(buyer);
    }

    function _send(address payable recipient) private {
        (bool success, ) = recipient.call{value: amount}("");
        if (!success) revert EtherTransferFailed(recipient, amount);
    }
}
```

The modifiers enforce least privilege at each entry point: only the buyer can deposit, release, or manage a refund request; only the seller can approve that request. In a fixed two-party deal, these explicit checks are enough to demonstrate the policy. Systems with many independently administered roles may benefit from OpenZeppelin’s [role-based `AccessControl`](https://docs.openzeppelin.com/contracts/5.x/access-control) instead.

## 🛠️ Step 2: Trace the Deposit, Release, and Refund Paths

```mermaid
stateDiagram-v2
  accTitle: Escrow state transitions
  accDescr: The buyer deposits to fund the escrow, then can release funds or request a refund. A refund request can be cancelled by the buyer or approved by the seller.
    AwaitingDeposit --> Funded: buyer deposits
    Funded --> Released: buyer releases
    Funded --> RefundRequested: buyer requests refund
    RefundRequested --> Funded: buyer cancels request
    RefundRequested --> Refunded: seller approves refund
```

Deploy from the intended buyer account and pass the seller address and exact price. The buyer then calls `deposit` with precisely that value. A smaller or larger payment reverts, and a second deposit is rejected because the state is no longer `AwaitingDeposit`.

Because the constructor captures `msg.sender`, deploying through a factory makes the factory the buyer, not the wallet that requested deployment. If a factory will create escrows, pass the buyer explicitly and authenticate that deployment path instead of assuming the transaction origin is the buyer. `amount` is denominated in wei; a front end should convert display units carefully and show the immutable seller and price before asking for a deposit.

The buyer and seller are immutable, so a deployment with the wrong address cannot be repaired in place. Before funding, verify both addresses on the deployment transaction; after funding, neither party can be replaced if a wallet is lost or compromised.

To pay the seller, the buyer calls `release` while the contract is `Funded`. To seek a refund, the buyer calls `requestRefund`; the deal remains funded in the contract until the seller calls `approveRefund`. The buyer can call `cancelRefundRequest` before approval to resume the release path. All other callers, repeated calls, and out-of-order transitions revert.

Both payout functions set a terminal state before `_send`. `call` forwards control to the recipient, so its fallback may execute arbitrary code; it is not safe merely because the recipient is familiar. If the recipient rejects ETH, `EtherTransferFailed` reverts and the escrow keeps its funds with the previous state intact. This makes retry possible if the recipient later accepts payment, but a permanently rejecting recipient has no alternate withdrawal path in this small design.

## 🧪 Step 3: Test Authorization and Transfer Failure

Create `test/SimpleEscrow.t.sol`. `forge-std/Test.sol` supplies `vm.prank`, `vm.expectRevert`, and assertions. The rejecting receiver verifies that failure rolls back the payout transition as well as preserving the ETH.

```solidity filename="SimpleEscrow.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SimpleEscrow} from "../src/SimpleEscrow.sol";

contract RejectEther {
    receive() external payable { revert(); }
}

contract SimpleEscrowTest is Test {
    address buyer = makeAddr("buyer");
    address seller = makeAddr("seller");
    uint256 constant AMOUNT = 1 ether;
    SimpleEscrow escrow;

    function setUp() public {
        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        escrow = new SimpleEscrow(payable(seller), AMOUNT);
        vm.prank(buyer);
        escrow.deposit{value: AMOUNT}();
    }

    function testBuyerReleasesToSeller() public {
        uint256 beforeBalance = seller.balance;
        vm.prank(buyer);
        escrow.release();
        assertEq(seller.balance, beforeBalance + AMOUNT);
        assertEq(uint256(escrow.state()), uint256(SimpleEscrow.State.Released));
    }

    function testSellerCannotRelease() public {
        vm.expectRevert(SimpleEscrow.Unauthorized.selector);
        vm.prank(seller);
        escrow.release();
    }

    function testRefundRequiresBothParties() public {
        uint256 beforeBalance = buyer.balance;
        vm.prank(buyer);
        escrow.requestRefund();
        vm.prank(seller);
        escrow.approveRefund();
        assertEq(buyer.balance, beforeBalance + AMOUNT);
        assertEq(uint256(escrow.state()), uint256(SimpleEscrow.State.Refunded));
    }

    function testRejectedPayoutRollsBack() public {
        RejectEther rejector = new RejectEther();
        vm.prank(buyer);
        SimpleEscrow failing = new SimpleEscrow(payable(address(rejector)), AMOUNT);
        vm.prank(buyer);
        failing.deposit{value: AMOUNT}();
        vm.expectRevert(
            abi.encodeWithSelector(
                SimpleEscrow.EtherTransferFailed.selector, address(rejector), AMOUNT
            )
        );
        vm.prank(buyer);
        failing.release();
        assertEq(uint256(failing.state()), uint256(SimpleEscrow.State.Funded));
        assertEq(address(failing).balance, AMOUNT);
    }
}
```

The suite covers a valid release, a caller that lacks permission, the two-party refund path, and a recipient that rejects ETH. The payout test matches the complete custom error, including recipient and amount; a selector alone does not match those encoded arguments. You can add cases for wrong deposit values, duplicate calls, and cancelling a refund request; each should assert both the revert and the unchanged state.

Foundry runs `setUp` before each test. `vm.deal` funds the test account, while `vm.prank` changes `msg.sender` for one contract call. The assertions check both the recipient balance and the enum state: a transfer alone does not prove it happened only once, and a state change alone does not prove the value arrived.

## ▶️ Step 4: Build and Run the Tests

Initialize a project with `forge init solidity-escrow`, place the contract and test in the paths above, and install `forge-std` if the template does not already include it with `forge install foundry-rs/forge-std`. Run:

```bash
forge build
forge test --match-contract SimpleEscrowTest -vv
```

Compilation should succeed and the four named tests should pass. Foundry discovers test contracts and functions by convention; see its [testing guide](https://getfoundry.sh/forge/tests) for test filtering and output options. A failure in the rejecting-recipient case usually means the error selector, call order, or state rollback assertion differs from the implementation.

---

---

## 🏁 Conclusion

This escrow limits each action to an explicit party and makes every payment depend on a valid state transition. Before adapting it for real funds, define deadlines, dispute resolution, and recovery for unavailable or rejecting recipients; review forced-ETH handling and the full threat model, then obtain an independent security audit.
