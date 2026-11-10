# API conventions

All product endpoints live below `/api/v1` and use JSON. Tenant-owned endpoints derive the workspace from authenticated context; clients must never select another tenant by request parameter.

Errors use the OpenAPI `Problem` schema with a stable `type`, human-readable `title`, HTTP `status`, optional `detail`, and request ID. Collections use cursor pagination with a bounded `limit` and optional `next_cursor`.

The checked-in [OpenAPI contract](openapi.yaml) is linted in CI. Add routes, validation rules, and examples to it in the same change as their handlers.
