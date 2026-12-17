---
title: 'Build an ERC-1155 Multi-Token Contract with OpenZeppelin'
publishedDate: '2026-10-16'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build and test an owner-minted ERC-1155 contract with single and batch transfers, operator approvals, receiver checks, and token metadata.'
thumbnail: '/images/openzeppelin-erc1155-multi-token-thumbnail.webp'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

Game items and collectibles do not always need a separate contract for every item type. ERC-1155 keeps balances for multiple token IDs in one contract and supports transferring several types in one transaction. In this tutorial, we will build an owner-minted inventory and test its permissions, transfers, and failure cases locally.

## 🌟 How the Inventory Works

Each ID identifies a token type, and each address can hold a quantity of that type. ID `1` could represent interchangeable potions, while ID `2` could represent a collectible. ERC-1155 does not itself make ID `2` unique: that requires an issuance policy limiting its supply. Our example has no such cap and allows the owner to mint any ID repeatedly.

OpenZeppelin implements the standard balance, transfer, approval, and receiver checks. We add two owner-only minting methods. The [ERC-1155 specification](https://eips.ethereum.org/EIPS/eip-1155) defines the interfaces; the [OpenZeppelin ERC-1155 guide](https://docs.openzeppelin.com/contracts/5.x/erc1155) explains the implementation.

## 📋 Prerequisites

- Foundry with `forge` and Git installed; verify with `forge --version` and `git --version`.
- Familiarity with Solidity, addresses, and a terminal. Internet access is needed for dependencies and the compiler.
- This example uses Solidity `0.8.31` and OpenZeppelin Contracts `5.6.0`. The tests run on a local EVM; no wallet, funds, RPC endpoint, or public deployment is required.

## 🛠️ Step 1: Set Up Foundry

Create a separate project and install the pinned OpenZeppelin release. `forge init` installs `forge-std`, which provides the test base and cheatcodes.

```bash
forge init erc1155-inventory
cd erc1155-inventory
forge install OpenZeppelin/openzeppelin-contracts@v5.6.0
```

Set the compiler and remappings in `foundry.toml`, retaining any other generated settings:

```toml filename="foundry.toml"
[profile.default]
src = "src"
test = "test"
libs = ["lib"]
solc_version = "0.8.31"
remappings = [
  "forge-std/=lib/forge-std/src/",
  "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
]
```

The directories `src/`, `test/`, `lib/forge-std/`, and `lib/openzeppelin-contracts/` should now exist. The first build may download the compiler.

## 🛠️ Step 2: Implement the Contract

Create `src/IremItems.sol`:

```solidity filename="IremItems.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract IremItems is ERC1155, Ownable {
    uint256 public constant POTION = 1;
    uint256 public constant RELIC = 2;

    constructor(string memory metadataURI) ERC1155(metadataURI) Ownable(msg.sender) {}

    function mint(address to, uint256 id, uint256 amount) external onlyOwner {
        _mint(to, id, amount, "");
    }

    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts)
        external
        onlyOwner
    {
        _mintBatch(to, ids, amounts, "");
    }
}
```

The deployer becomes the initial owner. Both methods accept any ID and amount; `POTION` and `RELIC` are convenient labels, not a whitelist. The batch arrays must have matching lengths. The inherited methods reject the zero recipient and check whether a recipient contract accepts ERC-1155 tokens. Single and batch operations emit the standard transfer events; see the [ERC-1155 API](https://docs.openzeppelin.com/contracts/5.x/api/token/erc1155).

:::warning
An owner can transfer its authority or renounce it through `Ownable`. Renouncing ownership permanently disables these owner-only mint methods unless the design changes; a compromised owner can issue arbitrary amounts. For a real deployment, choose an appropriate multisig or governance model, define issuance limits, and review the contract independently.
:::

## 🛠️ Step 3: Understand Metadata

Pass a URI template such as `ipfs://YOUR_METADATA_DIRECTORY_CID/{id}.json` to the constructor after replacing the placeholder CID. `uri(id)` returns that same template, even for an ID that has not been minted; it does not check whether a metadata file exists. Clients replace `{id}` with the lowercase hexadecimal ID, without `0x`, left-padded to 64 characters. Thus ID `1` resolves to a file named `0000000000000000000000000000000000000000000000000000000000000001.json` in the metadata directory.

A sample file for ID `1` is shown below. Replace the image CID with one you control, and publish the JSON and image separately. The example CIDs in the tests are placeholders, not accessible assets.

```json filename="0000000000000000000000000000000000000000000000000000000000000001.json"
{
  "name": "Irem Potion",
  "description": "A sample inventory item.",
  "image": "ipfs://YOUR_IMAGE_CID/potion.webp"
}
```

The contract does not upload or validate metadata. Store and pin the files, check gateway and wallet support for IPFS, and retain the CIDs. A content-addressed URI cannot make unavailable content available by itself.

## 🧪 Step 4: Test Balances and Permissions

Create `test/IremItems.t.sol`. Each test deploys a fresh contract; the test contract is its owner. The empty receiver contract deliberately lacks the required ERC-1155 callbacks.

```solidity filename="IremItems.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Test} from "forge-std/Test.sol";
import {IremItems} from "../src/IremItems.sol";

contract NonReceiver {}

contract IremItemsTest is Test {
    string private constant URI = "ipfs://example/{id}.json";
    address private alice = makeAddr("alice");
    address private bob = makeAddr("bob");
    address private operator = makeAddr("operator");
    IremItems private items;

    function setUp() public {
        items = new IremItems(URI);
    }

    function testMintAndUri() public {
        items.mint(alice, items.POTION(), 10);
        assertEq(items.balanceOf(alice, items.POTION()), 10);
        assertEq(items.uri(items.POTION()), URI);
    }

    function testBatchMintAndTransfer() public {
        uint256[] memory ids = new uint256[](2);
        ids[0] = items.POTION();
        ids[1] = items.RELIC();
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 5;
        amounts[1] = 1;
        items.mintBatch(alice, ids, amounts);

        vm.prank(alice);
        items.safeBatchTransferFrom(alice, bob, ids, amounts, "");
        assertEq(items.balanceOf(alice, ids[0]), 0);
        assertEq(items.balanceOf(alice, ids[1]), 0);
        assertEq(items.balanceOf(bob, ids[0]), 5);
        assertEq(items.balanceOf(bob, ids[1]), 1);
    }

    function testNonOwnerCannotMint() public {
        vm.prank(alice);
        vm.expectRevert();
        items.mint(alice, 1, 1);
    }

    function testOperatorApprovalAndRevocation() public {
        items.mint(alice, items.POTION(), 3);
        vm.prank(alice);
        items.setApprovalForAll(operator, true);
        vm.prank(operator);
        items.safeTransferFrom(alice, bob, 1, 2, "");
        assertEq(items.balanceOf(bob, items.POTION()), 2);
        assertEq(items.balanceOf(alice, items.POTION()), 1);

        vm.prank(alice);
        items.setApprovalForAll(operator, false);
        vm.prank(operator);
        vm.expectRevert();
        items.safeTransferFrom(alice, bob, 1, 1, "");
        assertEq(items.balanceOf(alice, items.POTION()), 1);
    }

    function testInsufficientBalanceReverts() public {
        items.mint(alice, items.POTION(), 1);
        vm.prank(alice);
        vm.expectRevert();
        items.safeTransferFrom(alice, bob, 1, 2, "");
        assertEq(items.balanceOf(alice, items.POTION()), 1);
    }

    function testBatchLengthMismatchReverts() public {
        uint256[] memory ids = new uint256[](2);
        uint256[] memory amounts = new uint256[](1);
        vm.expectRevert();
        items.mintBatch(alice, ids, amounts);
    }

    function testMintToNonReceiverReverts() public {
        NonReceiver receiver = new NonReceiver();
        vm.expectRevert();
        items.mint(address(receiver), 1, 1);
        assertEq(items.balanceOf(address(receiver), items.POTION()), 0);
    }
}
```

`setApprovalForAll` grants an operator authority over all of the holder's token IDs in this contract, not just one ID. Holders should only approve trusted operators and revoke approvals they no longer need. The failed receiver test also checks that the reverted transaction did not leave a balance behind.

## ▶️ Step 5: Build and Run

From the project root, run:

```bash
forge build
forge test --match-contract IremItemsTest -vv
```

The build should succeed and the filtered suite should report seven passing tests with no failures. It checks single minting, batch minting and transfer, unauthorized minting, operator revocation, insufficient balance, mismatched arrays, and an incompatible receiver. The URI assertion checks the returned template, not an IPFS upload or client-side substitution.

Contract recipients execute receiver callbacks during safe transfers and mints. If you extend the contract with state changes around these operations, account for reentrancy and keep invariants valid before external callbacks. There is no burn function, per-ID supply tracking, URI update, deployment script, or public-network test in this example. Remove the separate `erc1155-inventory` project directory when you no longer need it.

---

## 🏁 Conclusion

You now have an ERC-1155 inventory with owner-only single and batch minting and local tests for transfers, approvals, and rejected operations. Before deploying it, decide how IDs and supply are governed, publish and verify the metadata, and review the owner and callback trust boundaries.
