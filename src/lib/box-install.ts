import { LATEST_BOX_VERSION } from "@/lib/box-report";

// The install commands of a scanner box, shown with a new key and on /scanners.

export const BOX_NAMESPACE = "samma-scanner-box";
/** Reads the key from the terminal, so it stays out of the shell history. */
export const boxSecretCommand = (name: string, key: string) =>
  `kubectl -n ${BOX_NAMESPACE} create secret generic ${name} --from-file=${key}=/dev/stdin`;

export const BOX_INSTALL = `helm upgrade --install box oci://ghcr.io/samma-io/charts/samma-scanner-box \\
  --namespace ${BOX_NAMESPACE} --version ${LATEST_BOX_VERSION} \\
  --set samma.existingSecret=samma-box-key \\
  --set ai.provider=anthropic --set ai.model=claude-sonnet-5-6 \\
  --set ai.existingSecret=samma-box-ai \\
  --set 'allowedNetworks={192.168.1.0/24}'`;
