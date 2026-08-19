/** Stable text protocol shared by browser intake, Host routing, and presentation. */
export const ASSET_ID_PATTERN = 'vision:[A-Za-z0-9:_-]+'

const REFERENCE = new RegExp(`^Visual asset available through ([A-Za-z_][A-Za-z0-9_-]*): asset_id=(${ASSET_ID_PATTERN})\\.$`)

export interface AssetReference {
  readonly toolName: string
  readonly assetId: string
}

/** Render the exact text part accepted by the Host pre-step adapter. */
export function renderAssetReference(toolName: string, assetId: string): string {
  return `Visual asset available through ${toolName}: asset_id=${assetId}.`
}

/** Parse only a complete plugin-authored text part, never arbitrary user prose. */
export function parseAssetReference(text: string): AssetReference | undefined {
  const match = REFERENCE.exec(text)
  const toolName = match?.[1]
  const assetId = match?.[2]
  return toolName === undefined || assetId === undefined ? undefined : { toolName, assetId }
}
