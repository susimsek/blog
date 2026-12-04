---
title: 'Contract State, Mappings, and Events: Build an On-Chain Voting App'
publishedDate: '2026-11-30'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build and test a small Solidity voting contract to learn persistent state, address-keyed mappings, events, custom errors, and a one-vote-per-address rule.'
thumbnail: '/images/solidity-state-mapping-events-voting-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
---

A mapping and a counter can enforce a simple voting rule, but the details matter: contract state persists between transactions, callers are identified by addresses, and emitted events are logs rather than readable contract storage. This tutorial builds a small voting app and checks its behavior in Remix without connecting a wallet or using real funds.

## 🌟 Overview

You will deploy a contract with a fixed candidate list, record each voter in a mapping, increment the selected candidate’s vote count, and emit an event for off-chain readers. You will then test valid votes, duplicate attempts, and invalid candidate IDs in Remix VM. The example teaches Solidity mechanics; it is not a secure or fair public governance system.

Solidity state variables persist in contract storage. A mapping associates a key with a value, making `mapping(address => bool)` a natural way to record whether an address has voted. The `public` modifier also generates a read function for that mapping. Events provide a separate, efficient way for clients and indexers to observe transactions. See the official documentation for [mapping types](https://docs.soliditylang.org/en/latest/types.html#mapping-types), [events](https://docs.soliditylang.org/en/latest/contracts.html#events), and [custom errors](https://docs.soliditylang.org/en/latest/contracts.html#custom-errors).

## 📋 Prerequisites

- A browser and access to [Remix IDE](https://remix.ethereum.org/).
- Basic familiarity with functions, arrays, and Ethereum addresses.
- No wallet, test tokens, or paid network is needed; use Remix VM, a local simulated blockchain.

## 🛠️ Step 1: Write the Voting Contract

In Remix, create `Voting.sol` and paste in this complete contract. It accepts candidate names at deployment, rejects an empty list or empty names, and gives each address one vote for the lifetime of this deployed instance.

```solidity filename="Voting.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Voting {
    error EmptyCandidateList();
    error EmptyCandidateName(uint256 candidateId);
    error InvalidCandidate(uint256 candidateId);
    error AlreadyVoted(address voter);

    struct Candidate {
        string name;
        uint256 voteCount;
    }

    Candidate[] private candidates;
    mapping(address => bool) public hasVoted;

    event VoteCast(address indexed voter, uint256 indexed candidateId);

    constructor(string[] memory candidateNames) {
        if (candidateNames.length == 0) revert EmptyCandidateList();

        for (uint256 i = 0; i < candidateNames.length; i++) {
            if (bytes(candidateNames[i]).length == 0) {
                revert EmptyCandidateName(i);
            }
            candidates.push(Candidate({name: candidateNames[i], voteCount: 0}));
        }
    }

    function candidateCount() external view returns (uint256) {
        return candidates.length;
    }

    function candidate(uint256 candidateId)
        external
        view
        returns (string memory name, uint256 voteCount)
    {
        if (candidateId >= candidates.length) revert InvalidCandidate(candidateId);
        Candidate storage selected = candidates[candidateId];
        return (selected.name, selected.voteCount);
    }

    function vote(uint256 candidateId) external {
        if (hasVoted[msg.sender]) revert AlreadyVoted(msg.sender);
        if (candidateId >= candidates.length) revert InvalidCandidate(candidateId);

        hasVoted[msg.sender] = true;
        candidates[candidateId].voteCount += 1;
        emit VoteCast(msg.sender, candidateId);
    }
}
```

The constructor copies each supplied name into the `candidates` storage array. The parameter is in memory while construction runs; `Candidate storage selected` in the read function refers to an existing stored item without making a second storage copy. A mapping does not keep an enumerable list of its keys, so this contract can check a known address but cannot list every voter from `hasVoted` alone.

## 🛠️ Step 2: Compile and Deploy in Remix VM

Open the Solidity Compiler panel, select a compiler version compatible with `^0.8.20`, and compile `Voting.sol`. Then open Deploy & Run Transactions, select `Remix VM` as the environment, and deploy `Voting` with this constructor argument:

```text
["Alice", "Bob"]
```

The contract should deploy successfully. Expand the deployed instance and call `candidateCount`; it should return `2`. Call `candidate(0)` and `candidate(1)`; the results should be `Alice, 0` and `Bob, 0`. Remix documents its simulated environment and contract interaction in [Deploy & Run](https://remix-ide.readthedocs.io/en/latest/run.html).

## 🧪 Step 3: Cast and Verify a Vote

With the first Remix VM account selected, enter `0` in `vote` and send the transaction. The call changes persistent state, so Remix submits a transaction rather than a read-only call. After it succeeds, query `candidate(0)` again: the count should now be `1`. Query `hasVoted` with the selected account address; it should return `true`.

In the transaction details, inspect the emitted `VoteCast` log. Its indexed fields identify the voter and candidate ID so an external client can filter vote records. The event is not a value the contract can query later: contracts read storage, while off-chain applications can inspect logs. Solidity’s [event documentation](https://docs.soliditylang.org/en/latest/contracts.html#events) explains this distinction.

## 🛠️ Step 4: Check Duplicate and Invalid Votes

Send `vote(0)` again from the same account. Remix should show a revert with `AlreadyVoted`; the count must remain `1`. The check uses `msg.sender`, the address that called the contract, as the mapping key. This prevents that address from voting twice in this contract instance.

Before casting a valid vote from a fresh deployment or unused Remix account, try `vote(2)`. With only two candidates, valid IDs are `0` and `1`; the transaction should revert with `InvalidCandidate(2)`. A reverted call does not preserve attempted state writes, so `hasVoted` remains false and no vote count is added. On a real network, a reverting transaction can still consume gas even though its state changes are rolled back.

Select another Remix VM account and vote for candidate `1`. That address should succeed independently, and `candidate(1)` should return a count of `1`. This verifies address-scoped tracking, not one-person-one-vote: the same person can control multiple addresses.

## 🛠️ Step 5: Understand State Writes, Gas, and the Demo’s Limits

Each successful vote updates two storage values: the caller’s `hasVoted` entry and one candidate’s `voteCount`. It also writes a log for `VoteCast`. These state-changing operations cost gas in a real EVM transaction; read-only `view` calls do not modify contract state. Exact costs depend on compiler output, network rules, and whether storage slots are being initialized or updated, so do not treat Remix VM’s displayed cost as a production estimate. Ethereum’s [transaction documentation](https://ethereum.org/developers/docs/transactions/) describes gas and state changes.

This contract has no election dates, eligibility checks, voter authentication, privacy, delegation, or protection against a person creating many addresses. Votes and voter addresses are public on-chain data. Candidate names are fixed at deployment, and there is no administrator or reset function. Those choices keep the example small, not governance-ready. Solidity’s [security considerations](https://docs.soliditylang.org/en/latest/security-considerations.html) are a useful next read before designing contracts that hold value or make consequential decisions.

---

## 🏁 Conclusion

The voting app combines persistent state, a mapping keyed by `msg.sender`, bounds checks, custom errors, and an event that off-chain tools can index. Remix VM lets you verify its core behavior locally, but an address-level rule is not proof of a unique human voter. Before using this pattern for a real election, define identity, privacy, eligibility, timing, and independent security-review requirements.
