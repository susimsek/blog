---
title: 'Solidity EIP-712 Signatures: Typed Data and Verification'
publishedDate: '2026-09-21'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: >-
  Verify typed messages in Solidity with an EIP-712 domain, OpenZeppelin ECDSA
  recovery, a deadline, and per-signer nonces that prevent replay.
thumbnail: /images/solidity-eip712-typed-signatures-thumbnail.webp
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: ethereum
    name: Ethereum
    color: red
---

Signing an arbitrary hash gives a wallet user little context and can make signatures reusable in the wrong place. This tutorial defines a readable EIP-712 message, verifies it in Solidity, and consumes a nonce so the same authorization cannot be replayed.

## 🌟 What EIP-712 Adds

EIP-712 hashes structured data with a domain that identifies the application, version, chain, and verifying contract. The user can review named fields, while the domain makes a signature intended for one contract and chain produce a different digest elsewhere. OpenZeppelin's <code>EIP712</code> builds the domain digest; the contract still defines the exact struct encoding. See the [EIP-712 specification](https://eips.ethereum.org/EIPS/eip-712) and [OpenZeppelin cryptography API](https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography).

## 📋 Prerequisites

- Foundry installed with <code>forge</code>.
- Node.js and npm for the OpenZeppelin dependency.
- Basic Solidity types, mappings, and transaction familiarity.
- A development wallet or a local test account. Never use a production key for this exercise.

The example verifies a signed approval string. It does not transfer funds or grant permissions by itself.

## 🛠️ Step 1: Set Up OpenZeppelin Contracts

Create a Foundry project and install OpenZeppelin Contracts. Configure Foundry to resolve the package from <code>node_modules</code>.

```bash
forge init typed-message --no-git
cd typed-message
npm install @openzeppelin/contracts@5
```

Merge these values into the existing <code>[profile.default]</code> table in <code>foundry.toml</code>:

```toml filename="foundry.toml"
[profile.default]
src = "src"
out = "out"
libs = ["lib", "node_modules"]
remappings = ["@openzeppelin/contracts/=node_modules/@openzeppelin/contracts/"]
```

The EIP-712 helper and ECDSA library are imported from OpenZeppelin Contracts 5.x. Keep the package version pinned through the project's lockfile so builds use the same reviewed dependency.

## 🛠️ Step 2: Define the Domain, Message, and Replay Protection

Create <code>src/TypedMessageVerifier.sol</code>. The signed Message includes the signer, content, nonce, and deadline. Dynamic strings are hashed before they are placed in the struct hash, as required by EIP-712 encoding.

```solidity filename="TypedMessageVerifier.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

contract TypedMessageVerifier is EIP712 {
    bytes32 private constant MESSAGE_TYPEHASH =
        keccak256("Message(address signer,string contents,uint256 nonce,uint256 deadline)");

    mapping(address => uint256) public nonces;

    error InvalidSigner();
    error SignatureExpired();

    constructor() EIP712("Blog Message Verifier", "1") {}

    function verify(
        address signer,
        string calldata contents,
        uint256 deadline,
        bytes calldata signature
    ) external returns (bool) {
        if (signer == address(0)) revert InvalidSigner();
        if (block.timestamp > deadline) revert SignatureExpired();

        uint256 nonce = nonces[signer];
        bytes32 structHash = keccak256(
            abi.encode(
                MESSAGE_TYPEHASH,
                signer,
                keccak256(bytes(contents)),
                nonce,
                deadline
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address recoveredSigner = ECDSA.recover(digest, signature);

        if (recoveredSigner != signer) revert InvalidSigner();

        nonces[signer] = nonce + 1;
        return true;
    }
}
```

The function is intentionally callable by a relayer: <code>msg.sender</code> is not treated as the signer. The signer is recovered from the typed-data signature, and a successful transaction consumes that signer's current nonce. A simulated read such as <code>eth_call</code> does not persist the nonce change. If the signature is invalid, expired, or already used, the call reverts and the nonce does not advance. This ECDSA example does not validate ERC-1271 contract-wallet signatures; use and test an appropriate contract-signature verifier when supporting those wallets.

## 🛠️ Step 3: Prepare Matching Typed Data

The wallet must sign fields that match the Solidity type string and domain exactly. For a Sepolia deployment, the payload shape is:

```json filename="typed-data.json"
{
  "domain": {
    "name": "Blog Message Verifier",
    "version": "1",
    "chainId": 11155111,
    "verifyingContract": "0xYourDeployedContractAddress"
  },
  "primaryType": "Message",
  "types": {
    "EIP712Domain": [
      { "name": "name", "type": "string" },
      { "name": "version", "type": "string" },
      { "name": "chainId", "type": "uint256" },
      { "name": "verifyingContract", "type": "address" }
    ],
    "Message": [
      { "name": "signer", "type": "address" },
      { "name": "contents", "type": "string" },
      { "name": "nonce", "type": "uint256" },
      { "name": "deadline", "type": "uint256" }
    ]
  },
  "message": {
    "signer": "0xSigningAccountAddress",
    "contents": "Approve invoice 42",
    "nonce": "0",
    "deadline": "1800003600"
  }
}
```

Replace the contract and signer placeholders with checksummed addresses. Read the current nonce from <code>nonces(signer)</code> and choose a future deadline. The domain name and version must match the constructor; the chain ID and verifying contract must match the deployment that will verify the signature. Wallet signing APIs differ, but the domain, primary type, field order, and values must encode to the same EIP-712 digest.

## 🧪 Step 4: Sign and Verify Locally

A Foundry test can sign the same digest without exposing a real key. Save the following as <code>test/TypedMessageVerifier.t.sol</code>. It computes the EIP-712 domain separator for the deployed test instance, signs the digest with a test-only private key, then verifies that replaying the signature fails after the nonce changes.

```solidity filename="TypedMessageVerifier.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TypedMessageVerifier} from "../src/TypedMessageVerifier.sol";

contract TypedMessageVerifierTest is Test {
    uint256 private constant SIGNER_KEY = 0xA11CE;
    bytes32 private constant MESSAGE_TYPEHASH =
        keccak256("Message(address signer,string contents,uint256 nonce,uint256 deadline)");
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    TypedMessageVerifier private verifier;

    function setUp() public {
        verifier = new TypedMessageVerifier();
    }

    function testSignatureIsAcceptedOnce() public {
        vm.warp(1_800_000_000);
        address signer = vm.addr(SIGNER_KEY);
        string memory contents = "Approve invoice 42";
        uint256 deadline = block.timestamp + 3_600;

        bytes32 structHash = keccak256(
            abi.encode(
                MESSAGE_TYPEHASH,
                signer,
                keccak256(bytes(contents)),
                uint256(0),
                deadline
            )
        );
        bytes32 domainSeparator = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256(bytes("Blog Message Verifier")),
                keccak256(bytes("1")),
                block.chainid,
                address(verifier)
            )
        );
        bytes32 digest = keccak256(
            abi.encodePacked(hex"1901", domainSeparator, structHash)
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(SIGNER_KEY, digest);
        bytes memory signature = abi.encodePacked(r, s, v);

        assertTrue(verifier.verify(signer, contents, deadline, signature));
        assertEq(verifier.nonces(signer), 1);

        vm.expectRevert(TypedMessageVerifier.InvalidSigner.selector);
        verifier.verify(signer, contents, deadline, signature);
    }

    function testRejectsExpiredSignature() public {
        vm.warp(1_800_000_000);
        uint256 deadline = block.timestamp;
        vm.warp(deadline + 1);

        vm.expectRevert(TypedMessageVerifier.SignatureExpired.selector);
        verifier.verify(address(1), "Approve invoice 42", deadline, hex"");
    }
}
```

Run the suite:

```bash
forge test
```

Both tests should pass. The first proves the signature is accepted once and the nonce becomes <code>1</code>; its replay reverts. The second proves an expired request is rejected before signature recovery. The test key is deterministic public test data and must never be used to hold assets.

## 🛠️ Step 5: Bind the Signature to the Real Action

:::warning
The sample proves who signed a message and consumes a nonce; it does not execute an invoice approval. Anyone holding a valid signature can call the public verifier first and consume its nonce, so a separate later action relying on that signature can be blocked. Before using this pattern for a real action, put every action parameter that affects authorization into the typed struct, including an asset, amount, recipient, and any relayer restriction your rules require. Make verification and nonce consumption internal to the authorized action, and perform the state change atomically in the same transaction.
:::

Do not use signature bytes as a unique request ID. The nonce is the replay guard, the deadline limits how long the authorization is valid, and the EIP-712 domain separates the contract and chain. Add tests for wrong signers, changed fields, expired deadlines, nonce reuse, and the exact production action.

---

## 🏁 Conclusion

This contract defines a typed message, builds a domain-bound digest with OpenZeppelin, recovers the signer, and increments a per-signer nonce only after successful verification. Before production, bind every relevant action field, test replay and domain-mismatch cases, pin and review the cryptography dependency, and obtain an independent security review.
