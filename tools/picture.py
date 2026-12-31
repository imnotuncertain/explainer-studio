"""Paints pictures on this Mac with Z-Image-Turbo. picture.py job.json, prints JSON lines."""
import json, sys, time


def tell(**k):
    print(json.dumps(k), flush=True)


try:
    job = json.load(open(sys.argv[1]))
    tell(activity="Warming up the image model")
    import mlx.core as mx
    from mflux.models.common.config.model_config import ModelConfig
    from mflux.models.z_image.variants.z_image import ZImage

    mx.set_cache_limit(1_000_000_000)
    model = ZImage(model_config=ModelConfig.from_name("z-image-turbo"), model_path=job["model"])
    for i, p in enumerate(job["pictures"]):
        t = time.time()
        tell(activity=f"Painting picture {i + 1} of {len(job['pictures'])}", progress=i / len(job["pictures"]))
        model.generate_image(seed=p.get("seed", 7), prompt=p["prompt"], width=p["width"], height=p["height"], guidance=0.0, num_inference_steps=job.get("steps", 9)).save(path=p["out"], overwrite=True)
        tell(done=p["out"], seconds=round(time.time() - t))
    tell(result={})
except Exception as e:
    import traceback
    traceback.print_exc()
    tell(error=str(e)[:400])
    sys.exit(1)
