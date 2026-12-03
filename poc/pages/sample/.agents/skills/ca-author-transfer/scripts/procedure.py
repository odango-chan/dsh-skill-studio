def transfer_manifest(name: str) -> dict[str, str]:
    return {"name": name, "mode": "chunked"}
