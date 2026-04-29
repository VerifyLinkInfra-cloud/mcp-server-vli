# mcp-server-vli

**VLI Operational MCP Server.** Talk to your VerifyLink Infrastructure from Claude Code (or any MCP-compatible agent). Sixteen tools across seven groups expose sealed inventory, compliance state, attestations, registry queries, and live operational data.

Apache 2.0. Part of [VerifyLink Infrastructure](https://verifylinkinfra.com).

## What this unlocks

If your org runs Pact, WorkSpaces, TapIn, or Origin, this MCP turns your operational data into a conversation:

- *"Show me every cold-chain reading from yesterday that was outside spec, sealed."*
- *"Who attested to this audit bundle and when?"*
- *"What inventory has moved through node 47A this week?"*

Every response is backed by signed evidence. Claude doesn't *say* the cold chain stayed in spec — it shows you the sealed reading and the registry inclusion proof.

## Tools

**Health & dashboard**
- `vli_dashboard` · `vli_health`

**Compliance**
- `vli_incidents` · `vli_compliance_status` · `vli_attestations`

**Registry**
- `vli_registry_query` · `vli_seal_event`

**Inventory chain**
- `vli_inventory_status` · `vli_inventory_item` · `vli_inventory_chain`

**Patient & check-in**
- `vli_checkin_arrivals` · `vli_patient_receipts`

**Cold chain**
- `vli_coldseal_nodes` · `vli_coldseal_readings`

**Members & access**
- `vli_member_activity` · `vli_members_list`

## Install

```bash
git clone https://github.com/VerifyLinkInfra-cloud/mcp-server-vli.git
cd mcp-server-vli
npm install
```

## Configure for Claude Code

Add to your Claude Code MCP config:

```json
{
  "mcpServers": {
    "vli": {
      "command": "node",
      "args": ["./mcp-server-vli/src/server.js"],
      "env": {
        "VLI_WORKSPACES_API": "https://your-org.vliworkspaces.com",
        "VLI_REGISTRY_API":   "https://verifylinkinfra.com/registry-api",
        "VLI_SAPI_API":       "https://verifylinkinfra.com/sapi-api",
        "VLI_AUTH_TOKEN":     "your-sapi-token",
        "VLI_ORG_ID":         "your-org-id"
      }
    }
  }
}
```

## Related

- [`clearkey`](https://github.com/VerifyLinkInfra-cloud/clearkey) — Offline verification CLI for VLI bundles.
- [`mcp-ai-trust`](https://github.com/VerifyLinkInfra-cloud/mcp-ai-trust) — AI Trust MCP. Cryptographic accountability for AI agent decisions.

## License

Apache License 2.0 — see [LICENSE](./LICENSE).
