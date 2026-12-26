# Licenses and credits

- `assets/*.stl`, `assets/duck.*`: adapted from the Microduck 3D models, Copyright Pollen Robotics,
  https://github.com/pollen-robotics/microduck_rl. Modified: simplified, merged and converted (visual parts), reduced to convex hulls (collision parts).
  Licensed under CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode. These adaptations are shared under the same license.
- `assets/robot.xml`, `assets/config.json`: adapted from microduck_rl (Pollen Robotics), Apache License 2.0. Modified: motor settings written into the model.
- `ai/base.bin`: Pollen Robotics' velstand policy, Apache License 2.0. Modified: file format only.
- `ai/run_original.bin`: HannesVonEssen/microduck-running (https://huggingface.co/HannesVonEssen/microduck-running), Apache License 2.0. Modified: file format only.
- `ai/*.zip`: walk policies fine-tuned from Pollen Robotics' velstand policy, Apache License 2.0.
- Motor model in `src/sim.js`: ported from BAM (Marc Duclusaud & Gregoire Passault), https://github.com/Rhoban/bam, Apache License 2.0.
- `vendor/mujoco.*`: MuJoCo, Google DeepMind, Apache License 2.0. `vendor/three.*`, `vendor/BufferGeometryUtils.js`: three.js, MIT License.
- Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0
- `assets/trail.*`: made from ground scans Coast Land Rocks 02, 03 and 04 by Poly Haven (https://polyhaven.com), CC0. Modified: cropped, joined, tilted, stones lowered near the start.
