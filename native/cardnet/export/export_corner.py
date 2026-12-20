"""
export_corner.py
-----------------------------------------------------------------
One-time dev step: exports the trained YOLOv8-pose card corner detector (4 keypoints per card: top-left, top-right,
bottom-right, bottom-left of the card face; classes mtg / pokemon / yugioh, in that order) to the ONNX file that
native/cardnet's CornerDetector reads. Upload the result to the "Assets" release as corner_detector.onnx: the app downloads
it when "Corner detection" is turned on (Settings > Scanner).

    pip install ultralytics onnx onnxslim
    python export_corner.py --weights best.pt --output corner_detector.onnx

The graph's output is (1, 4 + 3 classes + 12 keypoint values, 8400) with no NMS in it; cardnet decodes it itself.
"""
import argparse
from pathlib import Path

from ultralytics import YOLO


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, required=True, help="trained YOLOv8-pose weights (.pt)")
    parser.add_argument("--output", type=Path, default=None, help="defaults to <weights>.onnx")
    parser.add_argument("--imgsz", type=int, default=640, help="must match cardnet::CornerDetector's input_size (default 640)")
    args = parser.parse_args()
    output = args.output or args.weights.with_suffix(".onnx")

    model = YOLO(str(args.weights))
    if list(model.model.yaml.get("kpt_shape", [])) != [4, 3] or len(model.names) != 3:
        raise SystemExit(f"expected a 4-keypoint, 3-class pose model, got kpt_shape={model.model.yaml.get('kpt_shape')} names={model.names}")
    print(f"Classes (in trained order): {model.names}")
    exported = Path(model.export(format="onnx", imgsz=args.imgsz, dynamic=False, simplify=True, opset=17))
    output.parent.mkdir(parents=True, exist_ok=True)
    if exported.resolve() != output.resolve():
        exported.replace(output)
    print(f"Wrote {output}")


if __name__ == "__main__":
    main()
