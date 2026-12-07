// Dynamic cost-estimate notice for the RStudio form.
//
// Shows a notice box under "Number of minutes":
//   "This job is estimated to cost up to $X.XX if run to completion."
//
// cost = hours x (GPUs x GPU rate(partition) + CPUs x CPU rate) x QoS multiplier
//   gpu-h200      -> $1.23 / GPU-hour
//   gpu-h200-mig  -> 1/7 of a full H200 per MIG slice
//   CPU cores     -> $0.02 / core-hour
//   urgent QoS    -> 2x
//
// It also fills "Memory (GB)" with the Slurm default for the request
// (30 GB per CPU on gpu-h200, 32 GB per GPU on gpu-h200-mig) until the user
// types their own value. Clearing the field returns it to automatic.
//
// It also shows, under the Partition and QoS dropdowns, the description of
// the selected item only. Limits come from `scontrol show partition`,
// `sacctmgr show qos` and sbatch --test-only (2026-12-07).
//
// OOD inlines this file on the form page. Field ids differ between OOD
// versions, so look fields up by id first and fall back to name suffixes.
(function () {
  'use strict';

  var GPU_RATE = 1.23;
  var CPU_RATE = 0.02;
  var GPU_RATES = {
    'gpu-h200': GPU_RATE,
    'gpu-h200-mig': GPU_RATE / 7
  };
  var QOS_MULTIPLIER = { 'urgent': 2 };
  var MEM_PER_CPU = 30; // GB, Slurm DefMemPerCPU
  var MEM_PER_MIG = 32; // GB, under the 34 GB-per-GPU cap on gpu-h200-mig
  var NOTE_ID = 'rstudio-cost-note';
  var memAuto = null; // null until the memory field is first seen
  // Descriptions are HTML. 'warn' shows the box in yellow instead of blue.
  var PARTITION_INFO = {
    'gpu-h200': {
      text: '<strong>gpu-h200</strong>: full NVIDIA H200 GPUs (141 GB VRAM each). ' +
            'Use 0 GPUs for a CPU-only RStudio session. With GPUs, up to 8 CPUs and ' +
            '240 GB of memory per GPU.'
    },
    'gpu-h200-mig': {
      text: '<strong>gpu-h200-mig</strong>: one MIG slice of an H200 (~18 GB VRAM, 1/7 of a card) ' +
            'per GPU requested, at 1/7 the price of a full GPU. Needs at least 1 GPU. ' +
            'Up to 2 CPUs and 34 GB of memory per GPU. Slices cannot talk to each other (no multi-GPU).'
    }
  };
  var QOS_INFO = {
    'interactive': {
      text: '<strong>interactive</strong>: up to 8 hours. Per job: up to 2 GPUs and 16 CPUs on one node. ' +
            '2 jobs at a time. The best fit for most RStudio sessions.'
    },
    'debug': {
      text: '<strong>debug</strong>: up to 1 hour. Per job: 1 GPU, 8 CPUs and 200 GB of memory. ' +
            '1 job at a time, with higher priority. For quick checks and short tests.'
    },
    'normal': {
      text: '<strong>normal</strong>: up to 24 hours. Per job: up to 16 GPUs and 128 CPUs. ' +
            'Per user: up to 48 GPUs and 384 CPUs across all jobs.'
    },
    'long': {
      text: '<strong>long</strong>: up to 7 days. Per job: up to 16 GPUs and 128 CPUs. ' +
            'Remember to end the session when you are done; an idle session is still billed.'
    },
    'wide': {
      text: '<strong>wide</strong>: up to 24 hours. Per job: up to 96 GPUs and 768 CPUs.'
    },
    'urgent': {
      warn: true,
      text: '<strong>urgent</strong>: highest priority, up to 3 days, billed at <strong>2x</strong> ' +
            'the normal rate. Needs at least 1 GPU. Use only for time-critical work.'
    },
    'inference': {
      text: '<strong>inference</strong>: per job, up to 8 GPUs and 64 CPUs.'
    },
    'admin': {
      text: '<strong>admin</strong>: reserved for cluster administrators.'
    }
  };
  var INFO_BOXES = [
    { field: 'auto_queues', id: 'rstudio-partition-note', info: PARTITION_INFO },
    { field: 'auto_qos', id: 'rstudio-qos-note', info: QOS_INFO }
  ];
  var INPUTS = ['num_gpus', 'num_cpus', 'num_hours', 'num_mins', 'auto_accounts', 'auto_queues', 'auto_qos'];

  function findField(name) {
    return document.getElementById(name) ||
           document.querySelector('[name="' + name + '"]') ||
           document.querySelector('[id$="_' + name + '"]') ||
           document.querySelector('[name$="[' + name + ']"]');
  }

  function fieldWrapper(field) {
    return (field.closest && field.closest('.form-group')) ||
           field.parentElement ||
           field.parentNode;
  }

  function num(name, fallback) {
    var field = findField(name);
    var v = field ? parseFloat(field.value) : NaN;
    return (isNaN(v) || v < 0) ? fallback : v;
  }

  // Create (once) an alert box at the bottom of a field's form group.
  function boxUnder(fieldName, id) {
    var box = document.getElementById(id);
    if (box) { return box; }
    var field = findField(fieldName);
    if (!field) { return null; }

    box = document.createElement('div');
    box.id = id;
    box.className = 'alert alert-info mt-2';
    var wrapper = fieldWrapper(field);
    if (wrapper) { wrapper.appendChild(box); }
    return box;
  }

  function noteBox() {
    return boxUnder('num_mins', NOTE_ID);
  }

  function updateInfoBoxes() {
    var ready = true;
    INFO_BOXES.forEach(function (cfg) {
      var field = findField(cfg.field);
      var box = boxUnder(cfg.field, cfg.id);
      if (!field || !box) { ready = false; return; }

      var entry = cfg.info[field.value];
      if (!entry) {
        box.style.display = 'none';
        return;
      }
      box.className = 'alert mt-2 ' + (entry.warn ? 'alert-warning' : 'alert-info');
      box.innerHTML = entry.text;
      box.style.display = '';
    });
    return ready;
  }

  function autoMemory() {
    var partition = findField('auto_queues');
    if (partition && partition.value === 'gpu-h200-mig') {
      return Math.max(1, Math.floor(num('num_gpus', 1))) * MEM_PER_MIG;
    }
    return Math.max(1, Math.floor(num('num_cpus', 1))) * MEM_PER_CPU;
  }

  function updateMemory() {
    var mem = findField('memory_gb');
    if (!mem) { return false; }
    var auto = String(autoMemory());

    if (memAuto === null) {
      // OOD restores the last submitted values, so a value that differs from
      // the computed default was set by the user last time: keep it.
      memAuto = (mem.value === '' || mem.value === auto);
      // Typing a value switches to manual. Leaving the field empty switches
      // back to automatic and refills it when the field loses focus.
      mem.addEventListener('input', function () {
        memAuto = (mem.value === '');
      });
      mem.addEventListener('change', function () {
        if (mem.value === '') { memAuto = true; updateMemory(); }
      });
    }

    if (memAuto) { mem.value = auto; }
    return true;
  }

  function update() {
    updateMemory();
    updateInfoBoxes();
    var partition = findField('auto_queues');
    var box = noteBox();
    if (!box || !partition) { return false; }

    var qos = findField('auto_qos');
    var hours = num('num_hours', 0) + num('num_mins', 0) / 60;
    var gpus = Math.floor(num('num_gpus', 0));
    var cpus = Math.max(1, Math.floor(num('num_cpus', 1)));
    var gpuRate = GPU_RATES[partition.value];
    if (gpuRate === undefined) { gpuRate = GPU_RATE; }
    var mult = (qos && QOS_MULTIPLIER[qos.value]) || 1;

    var cost = hours * (gpus * gpuRate + cpus * CPU_RATE) * mult;
    box.textContent = 'This job is estimated to cost up to $' + cost.toFixed(2) +
      ' if run to completion' + (mult > 1 ? ' (includes ' + mult + 'x urgent QoS rate).' : '.');
    return true;
  }

  function bind() {
    var allBound = true;
    INPUTS.forEach(function (name) {
      var field = findField(name);
      if (!field) { allBound = false; return; }
      if (field.getAttribute('data-rstudio-cost-bound') === 'true') { return; }
      field.setAttribute('data-rstudio-cost-bound', 'true');
      field.addEventListener('input', update);
      field.addEventListener('change', update);
    });
    return allBound;
  }

  // The inline script may run before the page settles, so retry for a few
  // seconds until all fields exist and the note is rendered.
  var attempts = 0;
  var timer = setInterval(function () {
    attempts += 1;
    var ready = update() && bind() && updateMemory() && updateInfoBoxes();
    if (ready || attempts > 40) { clearInterval(timer); }
  }, 250);
})();
