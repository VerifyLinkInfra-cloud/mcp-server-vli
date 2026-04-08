#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ═══════════════════════════════════════════════════════════════
// Configuration
// ═══════════════════════════════════════════════════════════════

const WORKSPACES_API = process.env.VLI_WORKSPACES_API || "https://vliworkspaces.com/api";
const REGISTRY_API = process.env.VLI_REGISTRY_API || "https://verifylinkinfra.com/registry-api";
const SAPI_API = process.env.VLI_SAPI_API || "https://verifylinkinfra.com/sapi-api/api/v1";
const AUTH_TOKEN = process.env.VLI_AUTH_TOKEN || "";
const ORG_ID = process.env.VLI_ORG_ID || "";
const SSH_HOST = process.env.VLI_SSH_HOST || "root@verifylinkinfra.com";

// ═══════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════

async function apiFetch(baseUrl, path, opts = {}) {
  const url = `${baseUrl}${path}`;
  const headers = {
    "Content-Type": "application/json",
    ...(AUTH_TOKEN ? { Authorization: `Bearer ${AUTH_TOKEN}` } : {}),
    ...(ORG_ID ? { "X-Org-Id": ORG_ID } : {}),
    ...opts.headers,
  };

  try {
    const res = await fetch(url, { ...opts, headers });
    const text = await res.text();
    try {
      return { status: res.status, data: JSON.parse(text) };
    } catch {
      return { status: res.status, data: text };
    }
  } catch (err) {
    return { status: 0, data: { error: err.message } };
  }
}

async function wsApi(path, opts) {
  return apiFetch(WORKSPACES_API, path, opts);
}

function fmt(data) {
  return typeof data === "string" ? data : JSON.stringify(data, null, 2);
}

// ═══════════════════════════════════════════════════════════════
// MCP Server
// ═══════════════════════════════════════════════════════════════

const server = new McpServer({
  name: "vli-ops",
  version: "1.0.0",
});

// ── Health & Status ──

server.tool(
  "vli_health",
  "Check health status of all VLI services (workspaces-api, sapi-api, registry)",
  {},
  async () => {
    const [ws, sapi, registry] = await Promise.all([
      apiFetch(WORKSPACES_API, "/health"),
      apiFetch(SAPI_API, "/health"),
      apiFetch(REGISTRY_API, "/health"),
    ]);

    return {
      content: [
        {
          type: "text",
          text: fmt({
            workspaces_api: { status: ws.status, ...ws.data },
            sapi_api: { status: sapi.status, ...sapi.data },
            registry: { status: registry.status, ...registry.data },
          }),
        },
      ],
    };
  }
);

// ── Registry & Proof Chain ──

server.tool(
  "vli_registry_query",
  "Query the VLI proof chain / registry for sealed events. Filter by event_type, actor, resource_type, or date range.",
  {
    event_type: z.string().optional().describe("Filter by event type (e.g. 'inventory.custody_event', 'patient.checkin', 'document.signed')"),
    actor: z.string().optional().describe("Filter by actor SAPI ID"),
    resource_type: z.string().optional().describe("Filter by resource type (e.g. 'inventory', 'checkin', 'document')"),
    limit: z.number().optional().describe("Max results (default 20)"),
    org_id: z.string().optional().describe("Organization ID (uses default if not set)"),
  },
  async ({ event_type, actor, resource_type, limit, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const params = new URLSearchParams();
    if (event_type) params.set("event_type", event_type);
    if (actor) params.set("actor", actor);
    if (resource_type) params.set("resource_type", resource_type);
    params.set("limit", String(limit || 20));

    const res = await wsApi(`/orgs/${targetOrg}/proof-events?${params}`);

    // Fallback: query proof_events directly if the route doesn't exist
    if (res.status === 404) {
      // Try the timeline endpoint which also queries proof events
      const fallback = await wsApi(`/orgs/${targetOrg}/timeline?${params}`);
      return { content: [{ type: "text", text: fmt(fallback.data) }] };
    }

    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_seal_event",
  "Inspect a specific sealed event by event ID. Returns payload hash, chain hash, signature, and full payload.",
  {
    event_id: z.string().describe("The event ID to inspect (e.g. 'evt-abc123')"),
    org_id: z.string().optional(),
  },
  async ({ event_id, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/timeline?event_id=${event_id}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Inventory ──

server.tool(
  "vli_inventory_status",
  "Get current inventory state for an organization — all items, stock levels, controlled substances, open checkouts, alerts.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/inventory/dashboard`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_inventory_item",
  "Look up a specific inventory item by ID. Returns details, stock, location, and full custody chain.",
  {
    item_id: z.string().describe("Inventory item ID"),
    org_id: z.string().optional(),
  },
  async ({ item_id, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/inventory/${item_id}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_inventory_chain",
  "Get the full sealed custody chain for an inventory item — every access, removal, return, count with proof hashes.",
  {
    item_id: z.string().describe("Inventory item ID"),
    org_id: z.string().optional(),
  },
  async ({ item_id, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/inventory/${item_id}/chain`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Patient Check-In ──

server.tool(
  "vli_checkin_arrivals",
  "Get today's patient check-in arrivals for a practice. Shows biometric status, forms, insurance, consent, staff verification.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/patient/checkin/arrivals?org_id=${targetOrg}`, {
      headers: { "X-Org-Id": targetOrg },
    });
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_patient_receipts",
  "Get check-in receipts for a patient by their SAPI ID. Shows what was shared, consent forms, payload hashes.",
  {
    limit: z.number().optional().describe("Max results (default 20)"),
  },
  async ({ limit }) => {
    const res = await wsApi(`/patient/receipts?limit=${limit || 20}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── ColdSeal ──

server.tool(
  "vli_coldseal_nodes",
  "List all ColdSeal temperature monitoring nodes for an organization. Shows current status, last reading, battery level.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/coldseal`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_coldseal_readings",
  "Get temperature readings from a ColdSeal node. Returns readings, min/max/avg stats, and out-of-range alerts.",
  {
    node_id: z.string().describe("ColdSeal node ID (e.g. 'VLI-CS-000001')"),
    hours: z.number().optional().describe("Hours of history to fetch (default 24)"),
    org_id: z.string().optional(),
  },
  async ({ node_id, hours, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/coldseal/${node_id}/readings?hours=${hours || 24}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Member Activity ──

server.tool(
  "vli_member_activity",
  "Get the full activity trail for a team member — attestations, check-in verifications, proof chain events, access events.",
  {
    sapi_id: z.string().describe("Member's SAPI ID"),
    org_id: z.string().optional(),
  },
  async ({ sapi_id, org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/access/member/${encodeURIComponent(sapi_id)}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_members_list",
  "List all members of an organization with their roles, SAPI IDs, trust levels.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/members`);
    // Try the auth endpoint which returns org members
    if (res.status === 404) {
      const fallback = await wsApi(`/orgs/${targetOrg}`);
      return { content: [{ type: "text", text: fmt(fallback.data) }] };
    }
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Compliance ──

server.tool(
  "vli_compliance_status",
  "Get compliance readiness status — framework coverage scores, controls met, gaps, open risks.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/compliance`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

server.tool(
  "vli_incidents",
  "List open incidents — security events, unauthorized access, temperature alerts, compliance gaps.",
  {
    org_id: z.string().optional(),
    status: z.string().optional().describe("Filter by status: open, investigating, resolved"),
    limit: z.number().optional(),
  },
  async ({ org_id, status, limit }) => {
    const targetOrg = org_id || ORG_ID;
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    params.set("limit", String(limit || 20));
    const res = await wsApi(`/orgs/${targetOrg}/incidents?${params}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Dashboard ──

server.tool(
  "vli_dashboard",
  "Get the WorkSpaces home dashboard — open tasks, incidents, pending approvals, sealed events count, compliance readiness.",
  {
    org_id: z.string().optional(),
  },
  async ({ org_id }) => {
    const targetOrg = org_id || ORG_ID;
    const res = await wsApi(`/orgs/${targetOrg}/dashboard`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ── Attestations ──

server.tool(
  "vli_attestations",
  "Get recent attestation events from SAPI mobile — scans, biometric confirmations, inventory actions.",
  {
    actor_id: z.string().optional().describe("Filter by actor SAPI ID"),
    limit: z.number().optional(),
  },
  async ({ actor_id, limit }) => {
    const params = new URLSearchParams();
    if (actor_id) params.set("actor_id", actor_id);
    params.set("limit", String(limit || 20));
    const res = await wsApi(`/attestations?${params}`);
    return { content: [{ type: "text", text: fmt(res.data) }] };
  }
);

// ═══════════════════════════════════════════════════════════════
// Start
// ═══════════════════════════════════════════════════════════════

const transport = new StdioServerTransport();
await server.connect(transport);
