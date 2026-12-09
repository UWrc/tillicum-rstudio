// Dynamic cost-estimate notice for the RStudio form.
//
// Shows a notice box under "Minutes":
//   "Maximum estimated cost: $X.XX. ..."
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
      text: '<strong>gpu-h200</strong>: Full NVIDIA H200 GPUs (141 GB VRAM each). ' +
            'For a session with no GPU, set GPUs to 0. ' +
            'Each GPU lets you request a maximum of 8 CPUs and 240 GB of memory.'
    },
    'gpu-h200-mig': {
      text: '<strong>gpu-h200-mig</strong>: Each GPU is one MIG slice of an H200 ' +
            '(approximately 18 GB VRAM, 1/7 of a card). A slice costs 1/7 of a full GPU. ' +
            'Request 1 GPU or more. Each GPU lets you request a maximum of 2 CPUs and 34 GB of memory. ' +
            'Slices cannot communicate with each other. Do not use this partition for multi-GPU work.'
    }
  };
  var QOS_INFO = {
    'interactive': {
      text: '<strong>interactive</strong>: Recommended for most RStudio sessions. ' +
            'Maximum time: 8 hours. Maximum for each job: 2 GPUs and 16 CPUs on one node. ' +
            'You can run 2 jobs at the same time.'
    },
    'debug': {
      text: '<strong>debug</strong>: For quick checks and short tests. Jobs start sooner (higher priority). ' +
            'Maximum time: 1 hour. Maximum for each job: 1 GPU, 8 CPUs and 200 GB of memory. ' +
            'You can run 1 job at a time.'
    },
    'normal': {
      text: '<strong>normal</strong>: Maximum time: 24 hours. ' +
            'Maximum for each job: 16 GPUs and 128 CPUs. ' +
            'Maximum for all your jobs together: 48 GPUs and 384 CPUs.'
    },
    'long': {
      text: '<strong>long</strong>: Maximum time: 7 days. ' +
            'Maximum for each job: 16 GPUs and 128 CPUs. ' +
            'You pay for the session also when you do not use it. End the session when your work is complete.'
    },
    'wide': {
      text: '<strong>wide</strong>: Maximum time: 24 hours. ' +
            'Maximum for each job: 96 GPUs and 768 CPUs.'
    },
    'urgent': {
      warn: true,
      text: '<strong>urgent</strong>: <strong>CAUTION: You pay 2 times the normal rate.</strong> ' +
            'Use this QoS only for time-critical work. Jobs have the highest priority. ' +
            'Maximum time: 3 days. Request 1 GPU or more.'
    },
    'inference': {
      text: '<strong>inference</strong>: Maximum for each job: 8 GPUs and 64 CPUs.'
    },
    'admin': {
      text: '<strong>admin</strong>: Only for cluster administrators.'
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
    box.textContent = 'Maximum estimated cost: $' + cost.toFixed(2) +
      (mult > 1 ? ' (includes the ' + mult + 'x urgent rate)' : '') +
      '. This is the cost if the session runs for the full time. ' +
      'If you end the session early, you pay less.';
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
