---
title: 'Upgradeable Solidity Contracts: Secure UUPS and Transparent Proxies'
publishedDate: '2026-08-19'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Build a UUPS proxy with Solidity 0.8.x and OpenZeppelin 5.x, preserve state across an upgrade, validate storage compatibility, and compare its controls with Transparent proxies.'
thumbnail: '/images/solidity-upgradeable-proxies-uups-transparent-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: openzeppelin
    name: OpenZeppelin
    color: green
  - id: security
    name: Security
    color: yellow
---

An upgradeable contract keeps a stable address while its implementation code changes. That flexibility also makes storage layout and upgrade authority part of the security boundary. This tutorial builds a UUPS proxy with Solidity 0.8.x and OpenZeppelin Contracts 5.x, then validates and tests an upgrade that preserves existing state.

## 🌟 Overview

The proxy receives a call and delegates execution to an implementation. The implementation supplies code, while the proxy retains the application state. We will deploy a `BoxV1`, initialize it atomically, append one field in `BoxV2`, and prove that the old value remains available after the upgrade.

```mermaid
flowchart LR
  accTitle: Upgradeable proxy call flow
  accDescr: A caller sends a call to the proxy. The proxy delegates to implementation code, which executes in the proxy context and uses application storage held by the proxy.
  Caller -->|call| Proxy
  Proxy -->|delegatecall| Implementation
  Proxy --- Storage[Application storage]
  Implementation -->|executes in proxy context| Storage
```

### `delegatecall` context

With `delegatecall`, code at the implementation address runs in the proxy's execution context. Storage writes, `address(this)`, and the contract balance belong to the proxy; `msg.sender` and `msg.value` remain those of the original call. A constructor on the implementation therefore cannot initialize the proxy's storage. Solidity documents these execution semantics in its [delegatecall guidance](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html#delegatecall-and-libraries).

### ERC-1967 slots

The proxy needs to remember which implementation to call without colliding with ordinary application variables. [ERC-1967](https://eips.ethereum.org/EIPS/eip-1967) reserves specific storage slots for proxy metadata, including the implementation address. The proxy's implementation slot is separate from the sequential storage used by `BoxV1` and `BoxV2`; the standard does not make incompatible application layouts safe.

### Choosing UUPS or Transparent

Both patterns use an ERC-1967 implementation slot, but place upgrade authority in different places. UUPS keeps upgrade code in the implementation and is paired with an `ERC1967Proxy`; Transparent proxies include admin routing and upgrade behavior in the proxy. OpenZeppelin's [proxy API](https://docs.openzeppelin.com/contracts/5.x/api/proxy#transparent-vs-uups) explains the tradeoffs and warns against combining a UUPS implementation with a Transparent proxy without a deliberate security design.

## 📋 Prerequisites

- Node.js supported by the installed Hardhat 3 release and npm.
- Solidity 0.8.24 or later in the 0.8.x line.
- Basic familiarity with Solidity functions, state variables, and contract deployment.
- A local development network or a configured test network. Do not experiment with upgrade scripts against a production proxy.

OpenZeppelin Contracts Upgradeable is a separate package from `@openzeppelin/contracts`; use its upgradeable base contracts for implementation logic. The OpenZeppelin Hardhat Upgrades plugin provides deployment and storage-layout validation. Its current Hardhat 3 setup is documented in [Using with Hardhat](https://docs.openzeppelin.com/upgrades-plugins/hardhat-upgrades).

## 🛠️ Step 1: Create the project and configure the toolchain

Create a TypeScript Hardhat 3 project using the Mocha and Ethers template, then add the OpenZeppelin packages. Keep the resolved package versions in the lockfile so a later build does not silently change compiler or plugin behavior.

```bash
mkdir upgradeable-box
cd upgradeable-box
npx hardhat --init
npm install @openzeppelin/contracts @openzeppelin/contracts-upgradeable
npm install --save-dev @nomicfoundation/hardhat-toolbox-mocha-ethers @openzeppelin/hardhat-upgrades
```

Register the Hardhat 3 toolbox and the OpenZeppelin plugin. The compiler version satisfies the source pragma below; the plugin and compiler versions should be pinned by the project's package lock.

```text filename="hardhat.config.ts"
import { defineConfig } from 'hardhat/config';
import hardhatToolboxMochaEthers from '@nomicfoundation/hardhat-toolbox-mocha-ethers';
import hardhatUpgrades from '@openzeppelin/hardhat-upgrades';

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers, hardhatUpgrades],
  solidity: { version: '0.8.24' },
});
```

After initialization, add `contracts/BoxV1.sol`, `contracts/BoxV2.sol`, and `test/box-upgrade.test.js` using the snippets below. `npx hardhat compile` should compile both implementations without upgrade-safety warnings.

## 🛠️ Step 2: Implement V1 and initialize the proxy safely

Application setup belongs in an `initializer`, not in the implementation constructor. The constructor below has only one purpose: lock the standalone implementation so nobody can claim its own storage. OpenZeppelin recommends `_disableInitializers()` for this protection in its [initializer guidance](https://docs.openzeppelin.com/upgrades-plugins/writing-upgradeable#initializing-the-implementation-contract).

```solidity filename="BoxV1.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

contract BoxV1 is Initializable, OwnableUpgradeable, UUPSUpgradeable {
    uint256 public value;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(uint256 initialValue, address initialOwner) public initializer {
        __Ownable_init(initialOwner);
        value = initialValue;
    }

    function setValue(uint256 nextValue) external onlyOwner {
        value = nextValue;
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}
}
```

`Initializable` ensures `initialize` can run once for each storage context. During proxy deployment the initializer is called by delegatecall, so its writes and owner assignment land in the proxy. The implementation's constructor locks only the implementation's own storage. Pass the intended owner explicitly; do not leave an initialized proxy controlled by an accidental deployer account.

`_authorizeUpgrade` is the UUPS access-control gate. This example uses `onlyOwner` to make that boundary visible; a production owner should normally be a reviewed multisig or timelock, not a developer's personal key. The UUPS interface in OpenZeppelin 5.x uses `upgradeToAndCall`; the [UUPS API](https://docs.openzeppelin.com/contracts/5.x/api/proxy#UUPSUpgradeable) also checks that an upgrade is called through a compatible proxy and that the new implementation reports the expected ERC-1822 UUID.

## 🛠️ Step 3: Add a storage-compatible V2

V2 inherits the V1 fields and appends `revision`. It does not reorder or change `value`, and it reuses the existing owner and initializer. This intentionally small change makes the storage-compatibility rule easy to see.

```solidity filename="BoxV2.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BoxV1} from "./BoxV1.sol";

contract BoxV2 is BoxV1 {
    uint256 public revision;

    function incrementRevision() external onlyOwner {
        revision += 1;
    }
}
```

The new field occupies a later application slot; after upgrading, `value` should still be `41` and `revision` should begin at `0`. Never insert a variable before an existing one, reorder inherited storage, change a stored variable's type, or repurpose a slot merely because the new source compiles. Such changes can reinterpret live proxy data and corrupt balances, roles, or other critical state. Read OpenZeppelin's [storage layout rules](https://docs.openzeppelin.com/upgrades-plugins/writing-upgradeable#modifying-your-contracts) before changing a real contract.

## 🧪 Step 4: Test initialization, authorization, and state preservation

This Hardhat test deploys a UUPS proxy, checks that the implementation and proxy cannot be initialized a second time, validates V2 before changing the proxy, then verifies old and new state. It also confirms that a different signer cannot invoke the UUPS upgrade function.

```text filename="box-upgrade.test.js"
import { expect } from 'chai';
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

describe('Box UUPS upgrade', function () {
  let ethers;
  let upgradesApi;

  before(async function () {
    const connection = await hre.network.create();
    ({ ethers } = connection);
    upgradesApi = await upgrades(hre, connection);
  });

  it('locks initialization, preserves state, and restricts upgrades', async function () {
    const [owner, outsider] = await ethers.getSigners();
    const BoxV1 = await ethers.getContractFactory('BoxV1');
    const BoxV2 = await ethers.getContractFactory('BoxV2');

    const implementation = await BoxV1.deploy();
    await implementation.waitForDeployment();
    await expect(implementation.initialize(7n, owner.address)).to.revert(ethers);

    const proxy = await upgradesApi.deployProxy(BoxV1, [41n, owner.address], { kind: 'uups' });
    const proxyAddress = await proxy.getAddress();

    expect(await proxy.value()).to.equal(41n);
    await expect(proxy.initialize(99n, owner.address)).to.revert(ethers);

    await upgradesApi.validateUpgrade(proxyAddress, BoxV2, { kind: 'uups' });
    const upgraded = await upgradesApi.upgradeProxy(proxyAddress, BoxV2, { kind: 'uups' });

    expect(await upgraded.value()).to.equal(41n);
    expect(await upgraded.revision()).to.equal(0n);
    await (await upgraded.incrementRevision()).wait();
    expect(await upgraded.revision()).to.equal(1n);

    const nextImplementation = await BoxV2.deploy();
    await nextImplementation.waitForDeployment();
    await expect(upgraded.connect(outsider).upgradeToAndCall(await nextImplementation.getAddress(), '0x')).to.revert(
      ethers,
    );
  });
});
```

Run the compile and test gates. Compilation should succeed, and the test should report one passing case; that case proves a single path, not overall contract security.

```bash
npx hardhat compile
npx hardhat test
```

## 🧪 Step 5: Validate and execute an upgrade

The deployment script initializes the proxy in the same operation that creates it. Store the printed proxy address as deployment metadata; it is the stable address users call, not the implementation address.

```text filename="deploy-box.ts"
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

async function main() {
  const connection = await hre.network.create();
  const { ethers } = connection;
  const upgradesApi = await upgrades(hre, connection);
  const [deployer] = await ethers.getSigners();
  const BoxV1 = await ethers.getContractFactory('BoxV1');

  const box = await upgradesApi.deployProxy(BoxV1, [41n, await deployer.getAddress()], { kind: 'uups' });
  await box.waitForDeployment();
  console.log('Proxy address:', await box.getAddress());
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

Before an upgrade, validate the new implementation against the proxy and then ask the plugin to upgrade it. `upgradeProxy` performs its own safety and compatibility checks as well; the explicit validation is a clear preflight gate and can run in CI before an authorized upgrade transaction.

```text filename="upgrade-box.ts"
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

async function main() {
  const proxyAddress = process.env.BOX_PROXY_ADDRESS;
  if (!proxyAddress) {
    throw new Error('Set BOX_PROXY_ADDRESS to the deployed proxy address');
  }

  const connection = await hre.network.create();
  const { ethers } = connection;
  const upgradesApi = await upgrades(hre, connection);
  const BoxV2 = await ethers.getContractFactory('BoxV2');

  await upgradesApi.validateUpgrade(proxyAddress, BoxV2, { kind: 'uups' });
  const box = await upgradesApi.upgradeProxy(proxyAddress, BoxV2, { kind: 'uups' });
  await box.waitForDeployment();
  console.log('Upgraded proxy:', await box.getAddress());
  console.log('Preserved value:', (await box.value()).toString());
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

Save the scripts as `scripts/deploy-box.ts` and `scripts/upgrade-box.ts`. For a local rehearsal, start a persistent development node in a separate terminal and leave it running:

```bash
npx hardhat node
```

In the project terminal, deploy to that node, set `BOX_PROXY_ADDRESS` to the printed proxy address, and run the upgrade against the same node:

```bash
npx hardhat run scripts/deploy-box.ts --network localhost
export BOX_PROXY_ADDRESS=0xYourDeployedProxyAddress
npx hardhat run scripts/upgrade-box.ts --network localhost
```

Replace the placeholder with the actual address before the upgrade. Separate default simulated runs do not share chain state; keeping the local node running preserves the deployed proxy between commands. The upgrade should keep the proxy address and report `Preserved value: 41`. Stop the node after testing; its development accounts and keys are public test data and must not be used on public networks.

For a test network, configure the intended network and signer in Hardhat and use that same network for both commands. A storage-layout incompatibility should stop validation; do not silence it with `unsafeSkipStorageCheck`. For a multisig or governance-controlled owner, use `prepareUpgrade` to validate and deploy the implementation separately, then submit the authorized UUPS call through that governance system. See the [Hardhat Upgrades API](https://docs.openzeppelin.com/upgrades-plugins/api-hardhat-upgrades#validateupgrade) for the exact options and behavior.

## 🛠️ Step 6: Compare proxy tradeoffs and harden operations

Choose one upgrade pattern for a deployment and document who can exercise it. Both patterns are upgradeable systems: control over the upgrade key can replace the behavior users trust at the proxy address.

### UUPS

UUPS keeps the upgrade entry point in the implementation. The proxy is smaller, but every implementation must preserve correct authorization and a valid upgrade path. A bad `_authorizeUpgrade` rule can give attackers control; an upgrade that removes the upgrade mechanism can permanently lock the proxy. OpenZeppelin uses ERC-1822 compatibility checks, but those checks do not replace access control or storage validation.

### Transparent

Transparent proxies put upgrade logic in the proxy and route upgrade authority through a `ProxyAdmin` in OpenZeppelin 5.x. This makes the proxy more complex and typically larger than the UUPS proxy, while separating admin calls from implementation calls to avoid selector-clash confusion. The admin cannot use the proxy as an ordinary implementation caller; use a separate application account for normal interactions. With the Hardhat plugin, select `{ kind: "transparent" }` when deploying this pattern and secure the `ProxyAdmin` owner.

### Storage and authority checklist

Before every production upgrade, review the exact source and compiler settings and check these boundaries:

- Keep every existing state variable in its original order and type. Append fields only when the validator confirms compatibility; review inheritance changes, structs, mappings, and packed fields with equal care.
- Use `reinitializer(version)` for new one-time migration logic. Protect it with the appropriate authorization and execute it atomically with the upgrade when possible; never call the original `initializer` again.
- Initialize the proxy during deployment and lock every implementation with `_disableInitializers()`. Do not leave a deployed proxy without an owner or recovery process.
- Put upgrade authority behind a multisig or timelock, test the unauthorized path, and rehearse the same transaction sequence on a fork or test network.
- Record the proxy and implementation addresses, source commit, compiler version, constructor/initializer arguments, and upgrade transaction. Confirm the ERC-1967 `Upgraded` event and read the implementation slot after the transaction.
- Never combine a UUPS implementation with a Transparent proxy casually. Because both patterns use the same implementation slot, UUPS upgrade functions may create a path around the Transparent admin boundary.

Static validation cannot prove business logic, governance, or migration behavior is safe. Test invariants against realistic old state, inspect the resulting bytecode and transaction, and obtain independent review for contracts that hold meaningful value.

---

## 🏁 Conclusion

This setup uses an ERC-1967 proxy for stable storage, a locked OpenZeppelin 5.x implementation, and UUPS authorization guarded by an explicit owner. The test and validation flow demonstrates state preservation, one-time initialization, and storage-layout checks; before production, rehearse the upgrade with the real multisig or timelock on a fork and review the migration as a separate security change.
