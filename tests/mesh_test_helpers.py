#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Shared test isolation helpers for Mesh Lab workspace suites."""

from __future__ import annotations

import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

import mesh_sync_adapter


class IsolatedMeshWorkspaceMixin:
    """Mixin redirecting mesh_sync_adapter._WORKSPACE_DIR into a temporary directory."""

    @classmethod
    def enter_isolated_mesh_workspace(cls) -> None:
        cls._iso_ws_orig_dir = mesh_sync_adapter._WORKSPACE_DIR
        cls._iso_ws_tmp_dir = tempfile.TemporaryDirectory(prefix="ftc_mesh_test_ws_")
        with mesh_sync_adapter._WORKSPACE_LOCK:
            mesh_sync_adapter._WORKSPACES.clear()
            mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
            mesh_sync_adapter._WORKSPACE_DIR = Path(cls._iso_ws_tmp_dir.name)

    @classmethod
    def exit_isolated_mesh_workspace(cls) -> None:
        orig_dir = getattr(cls, "_iso_ws_orig_dir", None)
        tmp_dir = getattr(cls, "_iso_ws_tmp_dir", None)
        with mesh_sync_adapter._WORKSPACE_LOCK:
            mesh_sync_adapter._WORKSPACES.clear()
            mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
            if orig_dir is not None:
                mesh_sync_adapter._WORKSPACE_DIR = orig_dir
        if tmp_dir is not None:
            tmp_dir.cleanup()
        cls._iso_ws_orig_dir = None
        cls._iso_ws_tmp_dir = None


@contextmanager
def isolated_mesh_workspace() -> Iterator[Path]:
    """Context manager redirecting mesh_sync_adapter._WORKSPACE_DIR temporarily."""
    orig_dir = mesh_sync_adapter._WORKSPACE_DIR
    tmp_dir = tempfile.TemporaryDirectory(prefix="ftc_mesh_ctx_ws_")
    try:
        with mesh_sync_adapter._WORKSPACE_LOCK:
            mesh_sync_adapter._WORKSPACES.clear()
            mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
            mesh_sync_adapter._WORKSPACE_DIR = Path(tmp_dir.name)
        yield Path(tmp_dir.name)
    finally:
        with mesh_sync_adapter._WORKSPACE_LOCK:
            mesh_sync_adapter._WORKSPACES.clear()
            mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
            mesh_sync_adapter._WORKSPACE_DIR = orig_dir
        tmp_dir.cleanup()
