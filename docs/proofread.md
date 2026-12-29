# Proofread

Agents can press the pen icon in the reply box to correct their English. Relay
shows the corrected message, and nothing changes until they press **Fix it**.

| Part | What it does | Where it runs |
| --- | --- | --- |
| [Harper](https://github.com/Automattic/harper) | Lights up the icon when the text looks wrong | The agent's browser |
| Qwen2.5-1.5B-Instruct with llama.cpp | Writes the correction | Our own server |

Both are free under the Apache 2.0 and MIT licences. Message text stays on our
server and is not stored or logged.

The API rejects a correction that changes a number, link, email address, emoji or
"not", that answers a question, or that replaces too many words. The rejected
line stays as it was, and the agent is told. These checks cannot catch every
change in meaning. English is the only language it corrects.

Proofread is a paid extra. The icon appears only when both are true:

- The server has a model, set with `PROOFREAD_URL`.
- An operator turned it on for the workspace. It is off for every workspace at first,
  and owners cannot turn it on themselves.

## Turn it on for staging

The model used up to 1.64 GB of memory in tests, and its limit is 2 GB. Check the **available** column
first, and leave room for the database and for image pulls during a deployment:

```sh
free -m
nproc
```

From the repository root on the host:

1. Download the model (1.1 GB) and check it.

   ```sh
   mkdir -p deploy/state/models
   curl -fL -o deploy/state/models/qwen2.5-1.5b-instruct-q4_k_m.gguf \
     https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf
   echo "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e  deploy/state/models/qwen2.5-1.5b-instruct-q4_k_m.gguf" | sha256sum -c
   chmod 755 deploy/state/models && chmod 644 deploy/state/models/*.gguf
   ```

2. Start it. It uses two processors unless `PROOFREAD_THREADS` in
   `deploy/.env.live` says otherwise.

   ```sh
   docker compose --env-file deploy/.env.live -f deploy/compose.proofread.yaml up -d --wait
   ```

3. Set `PROOFREAD_URL=http://proofread:8080` in `deploy/.env.live`, then run
   **Deploy staging** again so the API reads it.

With two processors on a laptop, one short correction took about 1.3 seconds and the
last of four at once about 4.8 seconds. A fifth person at the same moment is asked
to try again. Measure this on the host before relying on it.

## Choose who has it

Billing is not built yet, so an operator does this by hand. The workspace number is
in its address: `/w/123456/inbox` is workspace 123456. On the host:

```sh
docker compose --env-file deploy/.env.live -f deploy/compose.live.yaml exec -T postgres \
  psql -U whatsapp -d whatsapp -c \
  "UPDATE workspaces SET proofread=true WHERE number=123456 RETURNING number, name"
```

It should print one workspace. The icon appears when its people reload the page. Use
`false` to turn it off. To list who has it:

```sh
docker compose --env-file deploy/.env.live -f deploy/compose.live.yaml exec -T postgres \
  psql -U whatsapp -d whatsapp -c "SELECT number, name FROM workspaces WHERE proofread"
```

## Turn it off for everyone

Empty `PROOFREAD_URL` and deploy again. Then stop the model with
the command in step 2, using `down` in place of `up -d --wait`.

## Try it locally

Run the model from step 1 on port 8181, then start the stack with its address:

```sh
docker run --rm -p 127.0.0.1:8181:8080 -v "$PWD/deploy/state/models:/models:ro" \
  ghcr.io/ggml-org/llama.cpp:server -m /models/qwen2.5-1.5b-instruct-q4_k_m.gguf \
  --host 0.0.0.0 -c 2048 -np 1
PROOFREAD_URL=http://host.docker.internal:8181 docker compose up --build -d
```

`host.docker.internal` works in Docker Desktop. Turn Proofread on for your workspace
with the same SQL, through `docker compose exec postgres psql -U whatsapp -d whatsapp`. The browser tests use fixed answers
and need no model.
