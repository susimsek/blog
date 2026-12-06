---
title: 'Create and Test an ERC-20 Token with OpenZeppelin'
publishedDate: '2026-08-10'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a fixed-supply ERC-20 token with OpenZeppelin Contracts 5.x, then use Foundry to test transfers, allowances, and failure cases.'
thumbnail: '/images/openzeppelin-erc20-token-thumbnail.webp'
readingTime: '6 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'erc-20'
    name: 'ERC-20'
    color: 'cyan'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

An ERC-20 token is a smart contract with a shared interface for balances, transfers, and spending approvals. In this tutorial, you will build a fixed-supply token on OpenZeppelin Contracts 5.x and test its main behaviors with Foundry. The example keeps the supply policy deliberately small so the mechanics stay clear.

## 🌟 Overview

ERC-20 standardizes functions such as `transfer`, `approve`, `transferFrom`, `balanceOf`, and `allowance`, along with the `Transfer` and `Approval` events. Wallets and other contracts can integrate with tokens through this common interface. The [EIP-20 specification](https://eips.ethereum.org/EIPS/eip-20) defines that interface, but it does not prescribe how a token creates its supply.

OpenZeppelin provides a maintained implementation of the standard. We will inherit from its `ERC20` contract, set the token name and symbol in the constructor, and mint the initial supply once to the deployer. This contract will expose no owner and no public mint function.

ERC-20 balances are integers in base units. `decimals()` is metadata that helps wallets display those units: the OpenZeppelin default is 18, so a displayed token is conventionally represented by `10 ** 18` base units. This does not add fractional values to Solidity arithmetic; the contract still stores and transfers integer `uint256` amounts. See the [OpenZeppelin ERC-20 guide](https://docs.openzeppelin.com/contracts/5.x/erc20) and [API reference](https://docs.openzeppelin.com/contracts/5.x/api/token/erc20).

## 📋 Prerequisites

- Foundry installed, including `forge` and `cast`.
- Basic familiarity with Solidity contracts, addresses, and command-line tools.
- An internet connection for installing OpenZeppelin Contracts into the project.

All commands below run in a new local project. They do not deploy to a public network or require a wallet key.

## 🛠️ Step 1: Create a Foundry project

Create the project and add OpenZeppelin Contracts as a dependency:

```bash
forge init erc20-workshop
cd erc20-workshop
forge install OpenZeppelin/openzeppelin-contracts
```

Open `foundry.toml` and set the compiler version to one supported by OpenZeppelin Contracts 5.x. This example uses Solidity 0.8.24. Add the OpenZeppelin import remapping while preserving the `forge-std` remapping created by `forge init`:

```toml filename="foundry.toml"
[profile.default]
src = "src"
test = "test"
libs = ["lib"]
solc_version = "0.8.24"
remappings = [
  "forge-std/=lib/forge-std/src/",
  "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
]
```

If your generated configuration already has other settings, keep them and add the missing values rather than replacing unrelated project configuration. Pin and review dependency changes before a production release.

## 🛠️ Step 2: Implement a fixed-supply token

Create `src/WorkshopToken.sol` and add this contract. Leave the scaffold's `src/Counter.sol` in place if its generated script still imports it:

```solidity filename="WorkshopToken.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract WorkshopToken is ERC20 {
    constructor(uint256 initialSupply) ERC20("Workshop Token", "WORK") {
        _mint(msg.sender, initialSupply);
    }
}
```

The parent constructor stores the name and symbol. `_mint` updates the balance and total supply and emits the required mint `Transfer` event. The constructor argument is a base-unit amount, not a human-formatted token count. For a supply of 1,000 tokens with 18 decimals, pass `1_000 * 10 ** 18`.

This is a fixed-supply design because there is no callable mint function after deployment. OpenZeppelin intentionally leaves supply creation to the derived contract; its [supply guide](https://docs.openzeppelin.com/contracts/5.x/erc20-supply) explains common choices. A capped supply, ongoing minting, and burn support are different product decisions. If minting is needed, decide who can mint and how that authority is protected before adding `Ownable` or role-based access control.

## 🧪 Step 3: Test transfers and allowances

Create `test/WorkshopToken.t.sol`. The tests below deploy a fresh token for each case, transfer to two test accounts, and verify the resulting integer balances:

```solidity filename="WorkshopToken.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {WorkshopToken} from "../src/WorkshopToken.sol";

contract WorkshopTokenTest is Test {
    uint256 private constant ONE_TOKEN = 10 ** 18;
    uint256 private constant INITIAL_SUPPLY = 1_000 * ONE_TOKEN;

    WorkshopToken private token;
    address private alice = makeAddr("alice");
    address private bob = makeAddr("bob");

    function setUp() public {
        token = new WorkshopToken(INITIAL_SUPPLY);
    }

    function testInitialSupplyBelongsToDeployer() public view {
        assertEq(token.name(), "Workshop Token");
        assertEq(token.symbol(), "WORK");
        assertEq(token.decimals(), 18);
        assertEq(token.totalSupply(), INITIAL_SUPPLY);
        assertEq(token.balanceOf(address(this)), INITIAL_SUPPLY);
    }

    function testTransferUpdatesBalances() public {
        token.transfer(alice, 100 * ONE_TOKEN);

        assertEq(token.balanceOf(alice), 100 * ONE_TOKEN);
        assertEq(token.balanceOf(address(this)), 900 * ONE_TOKEN);
    }

    function testAllowanceAndTransferFrom() public {
        token.transfer(alice, 100 * ONE_TOKEN);

        vm.prank(alice);
        token.approve(address(this), 40 * ONE_TOKEN);
        token.transferFrom(alice, bob, 25 * ONE_TOKEN);

        assertEq(token.balanceOf(alice), 75 * ONE_TOKEN);
        assertEq(token.balanceOf(bob), 25 * ONE_TOKEN);
        assertEq(token.allowance(alice, address(this)), 15 * ONE_TOKEN);
    }

    function testTransferRevertsWhenBalanceIsTooLow() public {
        token.transfer(alice, 10 * ONE_TOKEN);

        vm.startPrank(alice);
        vm.expectRevert();
        token.transfer(bob, 11 * ONE_TOKEN);
        vm.stopPrank();
    }

    function testTransferFromRevertsWhenAllowanceIsTooLow() public {
        token.transfer(alice, 10 * ONE_TOKEN);

        vm.prank(alice);
        token.approve(address(this), 5 * ONE_TOKEN);

        vm.expectRevert();
        token.transferFrom(alice, bob, 6 * ONE_TOKEN);
    }
}
```

`vm.prank(alice)` makes the next call originate from Alice, which lets the test exercise approval as the token holder. The test contract then acts as the spender. OpenZeppelin Contracts 5.x reverts on failed transfers and insufficient allowance rather than returning `false`; the generic `vm.expectRevert()` checks that each invalid operation fails. For more specific assertions, tests can match the standard custom error and its arguments. Foundry documents these tools in its [testing guide](https://getfoundry.sh/forge/tests).

An allowance does not transfer tokens when it is created. It authorizes a spender to call `transferFrom` up to the approved amount; in OpenZeppelin, a successful call reduces a finite allowance by the amount spent. The maximum `uint256` allowance is treated as infinite and is not reduced. Setting an allowance to zero revokes the permission once that transaction takes effect; it cannot undo spending already executed. That is why the test checks both account balances and the finite allowance left after spending.

## 🧪 Step 4: Run the test suite

From the project root, run:

```bash
forge test --match-contract WorkshopTokenTest -vv
```

The expected result is five passing tests and no failures. If compilation fails, check that the source and test filenames match the imports, the OpenZeppelin remapping points to `lib/openzeppelin-contracts/contracts/`, and the selected compiler is Solidity 0.8.24. No network deployment is needed to run these tests.

## 🛠️ Step 5: Review the supply and authority model

Before adapting this sample, write down the maximum supply, who receives the initial allocation, and whether future minting or burning is allowed. This version has no owner privilege: after construction, nobody can create additional tokens through its interface. Adding an owner-controlled mint function changes the trust model; role-based permissions, a supply cap, multisig control, and monitoring may be appropriate depending on the product. These are security and governance choices, not requirements of ERC-20.

Also treat `decimals` as stable display metadata. Changing it or interpreting user input in the wrong units can make wallets and integrations show amounts incorrectly, even though the stored integer balances remain unchanged. Keep UI conversion explicit and test the exact base-unit values submitted to the contract.

---

## 🏁 Conclusion

You now have a fixed-supply ERC-20 built on OpenZeppelin 5.x and tests for metadata, balances, transfers, allowances, and reverts. Before production, add a documented supply policy, review dependency versions, and run security-focused tests and an independent contract review.
