# Clinical & medical reference with Health Vietnam MCP

Use [Health Vietnam MCP](https://github.com/healthvietnam/healthvietnam.com)
to query evidence-based medical guides, WHO Asia-Pacific clinical calculators,
and Vietnamese healthcare directory tools from Claude Code sessions in Dr. Claw.
The read-only Streamable HTTP endpoint requires no account or API key.

This guide uses Dr. Claw's existing Claude MCP settings, the same way as the
[Parallel Search MCP setup](parallel-search-mcp.md). Have Claude Code installed
and authenticated on the machine running the Dr. Claw server, as in the
[Quick Start](../README.md#quick-start). These steps configure Claude sessions.

## Privacy notice

Do not send identifiable patient records or protected health information (PHI) to
the public `https://healthvietnam.com/mcp` endpoint. Keep prompts anonymous and
use tool outputs strictly for reference rather than clinical diagnosis.

## Add the server

1. Open **Settings → Agents → Claude → MCP Servers**.
2. Click **Add MCP Server**, choose **User (Global)** scope, and enter
   `health-vietnam` as the server name.
3. Select **JSON Import** and paste this single-server configuration:

   ```json
   {
     "type": "http",
     "url": "https://healthvietnam.com/mcp",
     "headers": {
       "User-Agent": "dr-claw"
     }
   }
   ```

4. Click **Add Server**, then start a new Claude chat session in your project.

Or run this on the server machine as the same OS user that runs Dr. Claw:

```bash
claude mcp add --scope user --transport http health-vietnam https://healthvietnam.com/mcp --header "User-Agent: dr-claw"
```

## Example prompts

Once enabled, try asking Claude in a session:

- "Use Health Vietnam MCP to list available clinical calculation topics (`list_health_topics`)."
- "Calculate WHO Asia-Pacific BMI using `calculate_health_metric` for 65 kg and 170 cm."

## Remove

Remove `health-vietnam` from **Settings → Agents → Claude → MCP Servers**, or run:

```bash
claude mcp remove --scope user health-vietnam
```
