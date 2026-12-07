# tillicum-rstudio

Open OnDemand batch-connect app that runs RStudio Server, from a rocker
Apptainer image, on Tillicum.

Ported from the Klone app. Klone picked a partition per condo or checkpoint
queue and a GPU type. Tillicum schedules by QoS instead, so the form uses
OnDemand's `auto_accounts`, `auto_queues` and `auto_qos` and asks only for GPU,
CPU, memory and wall-time counts.

## Slurm rules the form follows

These rules are enforced by Tillicum's job-submit plugin. They were checked with
`sbatch --test-only` on 2026-12-07.

| Partition      | GPUs   | CPUs per GPU | Memory per GPU | Default memory |
|----------------|--------|--------------|----------------|----------------|
| `gpu-h200`     | 0 or more (0 = CPU-only) | at most 8 | at most 240 GB | 30 GB per CPU |
| `gpu-h200-mig` | 1 or more | at most 2 | at most 34 GB | app asks for 32 GB per GPU |

QoS limits come from `sacctmgr show qos`. Which QoS each account can use is
filtered by `auto_qos`.

## Containers

The images are stored in `/gpfs/containers/rstudio/`. To add another rocker
flavour, pull it there from a login node:

    APPTAINER_CACHEDIR=/gpfs/scrubbed/$USER/apptainer/cache \
      apptainer pull /gpfs/containers/rstudio/rocker-<flavour>_<ver>.sif docker://rocker/<flavour>:<ver>

Then add it to the `sif` options in `form.yml`.
