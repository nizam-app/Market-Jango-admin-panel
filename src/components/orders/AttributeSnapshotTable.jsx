import React from "react";

/**
 * @param {{ attribute_table?: { sku?: string, attributes?: Record<string, string> } | null }} props
 */
export default function AttributeSnapshotTable({ attributeTable }) {
  if (!attributeTable || typeof attributeTable !== "object") return null;

  const sku = attributeTable.sku ? String(attributeTable.sku) : "";
  const attrs =
    attributeTable.attributes && typeof attributeTable.attributes === "object"
      ? attributeTable.attributes
      : Object.fromEntries(
          Object.entries(attributeTable).filter(([k]) => k !== "sku" && k !== "attributes"),
        );

  const entries = Object.entries(attrs || {}).filter(([, v]) => v != null && String(v).trim() !== "");
  if (!sku && entries.length === 0) return null;

  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
      <p className="font-semibold text-gray-700 mb-1">Variant snapshot</p>
      {sku ? <p className="mb-1 font-mono">SKU: {sku}</p> : null}
      {entries.length > 0 ? (
        <table className="w-full text-left border-collapse">
          <tbody>
            {entries.map(([key, val]) => (
              <tr key={key} className="border-t border-gray-200/80 first:border-t-0">
                <td className="py-0.5 pr-3 font-medium text-gray-600 align-top">{key}</td>
                <td className="py-0.5 text-gray-900">{String(val)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}