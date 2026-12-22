"""
export_dino.py
-----------------------------------------------------------------
One-time dev step: exports DINOv2 (dinov2_vits14, from torch.hub) to ONNX,
for native/cardnet's DinoEmbedder. Not part of the app's runtime and not
bundled into a packaged build — this is the one thing in the repo that needs
Python, because converting a trained PyTorch model needs PyTorch.

    pip install torch
    python export_dino.py --output <data dir>/dinov2_vits14.onnx

<data dir> is Binder's data directory — the one next to cards.sqlite3 (see
BUILDING.md at the repo root).

Known gotcha: torch.hub's DINOv2 implementation uses xFormers' fused
attention kernels when xFormers is importable, and those don't always
trace/export cleanly through torch.onnx.export. If export fails with an
opaque error inside an attention block, `pip uninstall xformers` first —
DINOv2 falls back to a plain-PyTorch attention implementation that
exports reliably, and produces numerically identical output (xFormers is
a fused-kernel *speed* optimization, not a different computation).
"""
import argparse
import hashlib
from pathlib import Path

import torch

# Both halves of the model are pinned, because what this produces is shipped to every install: the code torch.hub runs
# (a commit, not the repository's default branch) and the weights (by SHA-256).
DINO_REPO = "facebookresearch/dinov2:7764ea0f912e53c92e82eb78a2a1631e92725fc8"
WEIGHTS_URL = "https://dl.fbaipublicfiles.com/dinov2/dinov2_vits14/dinov2_vits14_pretrain.pth"
WEIGHTS_SHA256 = "b938bf1bc15cd2ec0feacfe3a1bb553fe8ea9ca46a7e1d8d00217f29aef60cd9"


def fetch_weights():
    """Puts the checked weights where torch.hub looks for them, so it loads these instead of downloading."""
    path = Path(torch.hub.get_dir()) / "checkpoints" / WEIGHTS_URL.rsplit("/", 1)[1]
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        torch.hub.download_url_to_file(WEIGHTS_URL, str(path))
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != WEIGHTS_SHA256:
        raise SystemExit(f"{path}: SHA-256 {digest}, expected {WEIGHTS_SHA256}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("dinov2_vits14.onnx"))
    parser.add_argument("--opset", type=int, default=17)
    args = parser.parse_args()

    print("Loading dinov2_vits14 via torch.hub...")
    fetch_weights()
    # skip_validation: torch.hub's check only recognizes branch and tag heads, not an arbitrary commit
    model = torch.hub.load(DINO_REPO, "dinov2_vits14", trust_repo=True, skip_validation=True)
    model.eval()

    # DINOv2's forward takes an optional `masks` argument (None at inference). Tracing the bare model exports it as a
    # second, required graph input, which cardnet::DinoEmbedder doesn't provide. Wrapping it gives a single-input graph.
    class ImageOnly(torch.nn.Module):
        def __init__(self, inner):
            super().__init__()
            self.inner = inner

        def forward(self, x):
            return self.inner(x)

    model = ImageOnly(model).eval()

    # cardnet::DinoEmbedder always feeds exactly one 224x224 crop — fixed
    # shapes throughout, no dynamic axes needed.
    dummy = torch.zeros(1, 3, 224, 224, dtype=torch.float32)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    print(f"Exporting to {args.output} (opset {args.opset})...")
    torch.onnx.export(
        model,
        dummy,
        str(args.output),
        input_names=["input"],
        output_names=["embedding"],
        opset_version=args.opset,
        dynamo=False,  # the legacy TorchScript-based exporter traces DINOv2's blocks more reliably
    )

    import onnx

    onnx.checker.check_model(onnx.load(str(args.output)))
    print(f"OK: {args.output} is a valid ONNX model.")


if __name__ == "__main__":
    main()
