---
title: 'Create an ERC-721 NFT with OpenZeppelin: Minting and Metadata'
publishedDate: '2026-09-10'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build a capped ERC-721 collection with OpenZeppelin Contracts 5.6.0, IPFS metadata, owner-controlled safe minting, and Foundry tests.'
thumbnail: '/images/openzeppelin-erc721-nft-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

An ERC-721 token represents a distinct item with its own owner and metadata. This tutorial builds a small collection using OpenZeppelin Contracts 5.6.0: only the owner can mint, the supply is capped, and each token points to a JSON metadata file. You can compile and test everything locally; deploying to a public network is optional.

## 🌟 Overview: Build a Small, Capped Collection

ERC-721 defines common ownership, transfer, approval, and metadata interfaces for non-fungible tokens. OpenZeppelin provides the standard implementation, so the collection only needs to define its name, symbol, minting policy, and metadata location. The [EIP-721 specification](https://eips.ethereum.org/EIPS/eip-721) describes the standard, while the [OpenZeppelin ERC-721 guide](https://docs.openzeppelin.com/contracts/5.x/erc721) explains its Contracts 5.x implementation.

The example uses token IDs from 1 to 100. The deployer is the owner and the only account allowed to mint. `safeMint` checks that a recipient contract knows how to receive ERC-721 tokens, and `tokenURI` resolves to a per-token JSON file. This is a learning example, not a complete marketplace or production collection.

## 📋 Prerequisites

- Foundry installed, including `forge`; confirm it works with `forge --version`.
- Basic familiarity with Solidity contracts, addresses, and command-line tools.
- Internet access to install OpenZeppelin Contracts and download the Solidity compiler.
- No wallet, funded account, or public network is needed for the build and tests.

The contract uses Solidity 0.8.31 and OpenZeppelin Contracts 5.6.0. The snippets below use those versions consistently.

## 🛠️ Step 1: Create the Foundry Project

Initialize a new project and install the pinned OpenZeppelin release. `forge init` also creates the standard source and test folders and installs `forge-std` for the tests.

```bash
forge init erc721-nft
cd erc721-nft
forge install OpenZeppelin/openzeppelin-contracts@v5.6.0
```

The project should now contain `src/`, `test/`, `lib/forge-std/`, and `lib/openzeppelin-contracts/`. Set the compiler and import remappings in `foundry.toml`. If the generated file has other settings, keep them and add or update only these entries:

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

The exact compiler version matches the contract pragma and OpenZeppelin 5.6.0. A successful initial `forge build` should finish with `Compiler run successful!`; it may download the compiler the first time.

## 🛠️ Step 2: Prepare One Token's Metadata

An ERC-721 `tokenURI` points to a JSON document. Create metadata for token 1, then upload the JSON files and their referenced images to an IPFS directory or another content-addressed store. Replace the example image CID with the CID of an image you control; this article does not create or include image assets.

```json filename="1.json"
{
  "name": "Irem Collection #1",
  "description": "A sample collectible from the Irem Collection.",
  "image": "ipfs://REPLACE_WITH_IMAGE_CID/1.webp",
  "attributes": [
    {
      "trait_type": "Scene",
      "value": "Star Garden"
    }
  ]
}
```

The image URL belongs inside the metadata JSON; the contract returns the metadata URL. If the metadata directory has CID `bafy...`, pass `ipfs://bafy.../` as the base URI. The trailing slash matters because the contract appends `<tokenId>.json`. For the pinned metadata to remain stable, use content-addressed storage and keep a copy of the files and their CIDs.

## 🛠️ Step 3: Implement the Collection

Create `src/IremCollection.sol`. `ERC721` supplies the standard token behavior; `Ownable` restricts minting to the account set as the initial owner. In OpenZeppelin Contracts 5.x, pass that owner to `Ownable` in the constructor. The [access control guide](https://docs.openzeppelin.com/contracts/5.x/access-control) covers ownership and its trust implications.

```solidity filename="IremCollection.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

contract IremCollection is ERC721, Ownable {
    using Strings for uint256;

    uint256 public constant MAX_SUPPLY = 100;
    uint256 public totalMinted;

    string private _metadataBaseURI;

    error InvalidMetadataBaseURI();
    error InvalidRecipient();
    error SupplyCapReached();

    event TokenMinted(address indexed recipient, uint256 indexed tokenId);

    constructor(string memory metadataBaseURI)
        ERC721("Irem Collection", "IREM")
        Ownable(msg.sender)
    {
        bytes memory uriBytes = bytes(metadataBaseURI);
        if (uriBytes.length == 0 || uriBytes[uriBytes.length - 1] != 0x2f) {
            revert InvalidMetadataBaseURI();
        }
        _metadataBaseURI = metadataBaseURI;
    }

    function safeMint(address recipient) external onlyOwner returns (uint256 tokenId) {
        if (recipient == address(0)) revert InvalidRecipient();
        if (totalMinted >= MAX_SUPPLY) revert SupplyCapReached();

        tokenId = totalMinted + 1;
        totalMinted = tokenId;
        _safeMint(recipient, tokenId);

        emit TokenMinted(recipient, tokenId);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat(_metadataBaseURI, tokenId.toString(), ".json");
    }
}
```

The base URI should identify a directory and end in `/`, such as `ipfs://bafy.../`; the constructor rejects an empty URI or one without that trailing slash. `tokenURI(1)` then returns `ipfs://bafy.../1.json`. The override checks that the token exists before returning a URI; OpenZeppelin's [ERC-721 API](https://docs.openzeppelin.com/contracts/5.x/api/token/erc721) documents `tokenURI`, `_requireOwned`, and the safe-mint behavior.

`totalMinted` increases before `_safeMint` calls a recipient contract. If that contract rejects the token, the whole transaction reverts, including the counter update. There is intentionally no burn function, so this counter is also the number of IDs issued and cannot exceed `MAX_SUPPLY`.

## 🧪 Step 4: Test Minting, Metadata, and Rejections

Create `test/IremCollection.t.sol`. Each test starts from a fresh collection. The suite checks the owner and metadata of a minted token, rejects non-owner and invalid-recipient calls, verifies the safe-receiver check, and exercises the supply cap.

```solidity filename="IremCollection.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Test} from "forge-std/Test.sol";
import {IremCollection} from "../src/IremCollection.sol";

contract NonERC721Receiver {}

contract IremCollectionTest is Test {
    string private constant BASE_URI = "ipfs://bafyexamplemetadata/";
    address private recipient = makeAddr("recipient");

    IremCollection private collection;

    function setUp() public {
        collection = new IremCollection(BASE_URI);
    }

    function testOwnerMintsTokenWithMetadataURI() public {
        uint256 tokenId = collection.safeMint(recipient);

        assertEq(tokenId, 1);
        assertEq(collection.ownerOf(tokenId), recipient);
        assertEq(collection.tokenURI(tokenId), string.concat(BASE_URI, "1.json"));
        assertEq(collection.totalMinted(), 1);
    }

    function testNonOwnerCannotMint() public {
        vm.expectRevert();
        vm.prank(recipient);
        collection.safeMint(recipient);
    }

    function testMintRejectsZeroAddress() public {
        vm.expectRevert(IremCollection.InvalidRecipient.selector);
        collection.safeMint(address(0));
    }

    function testSafeMintRejectsContractWithoutReceiverHook() public {
        NonERC721Receiver receiver = new NonERC721Receiver();

        vm.expectRevert();
        collection.safeMint(address(receiver));

        assertEq(collection.totalMinted(), 0);
    }

    function testConstructorRejectsInvalidMetadataBaseURI() public {
        vm.expectRevert(IremCollection.InvalidMetadataBaseURI.selector);
        new IremCollection("");

        vm.expectRevert(IremCollection.InvalidMetadataBaseURI.selector);
        new IremCollection("ipfs://bafyexamplemetadata");
    }

    function testOwnerCannotExceedSupplyCap() public {
        for (uint256 i; i < collection.MAX_SUPPLY(); ++i) {
            collection.safeMint(recipient);
        }

        vm.expectRevert(IremCollection.SupplyCapReached.selector);
        collection.safeMint(recipient);
    }
}
```

The test contract is the collection owner because it deploys the collection in `setUp`. `vm.prank` changes the sender for one call, and `vm.expectRevert` checks a failing call. The non-receiver test also verifies transaction atomicity: because the safe mint reverts, `totalMinted` remains zero. See Foundry's [testing guide](https://getfoundry.sh/forge/tests) for cheatcodes and test discovery.

## ▶️ Step 5: Build and Run the Tests

Run both commands from the project root:

```bash
forge build
forge test --match-contract IremCollectionTest -vv
```

The build should report `Compiler run successful!`; the test output should show six passing test functions and no failures. The constructor test checks both an empty URI and one without a trailing slash. Another test fills all 100 token IDs to verify the cap. The suite runs on Foundry's local EVM: it does not publish metadata, connect a wallet, or deploy the collection to a testnet.

---

## 🏁 Conclusion

You now have a capped ERC-721 collection whose owner can safely mint tokens with predictable IPFS metadata URLs, plus tests for the main permission and failure cases. Before using it publicly, verify every metadata file and image CID, decide whether a single owner is an acceptable trust model, and arrange an independent security review. A public-network deployment is a separate, optional step.
