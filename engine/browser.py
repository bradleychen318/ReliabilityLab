"""Pack the shared scientific engine for execution in a browser worker."""

import base64
import json
import math

import numpy as np

from . import course, design, fault_tree, life, markov, systems

ROUTES = {"metrics": life.indicators, "rbd": systems.rbd, "fta": fault_tree.fault_tree,
          "markov": markov.analyze, "fmea": design.fmea, "allocation": design.allocate,
          "prediction": design.predict, "course": course.run}
BACKGROUND = {"fit":life.fit,"simulation":systems.simulate}


def native(value):
    if isinstance(value, np.ndarray):
        return native(value.tolist())
    if isinstance(value, np.generic):
        return native(value.item())
    if isinstance(value, dict):
        return {str(key): native(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [native(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def invoke(action, serialized, progress):
    data = json.loads(serialized)
    if action in BACKGROUND:
        result = BACKGROUND[action](data, progress)
    elif action == "report":
        from . import report
        result = report.export(data)
    elif action in ("preview", "import", "dataset"):
        from . import files
        command = {"preview":files.workbook,"import":files.data_import,"dataset":files.data_export}
        result = command[action](data)
    else:
        result = ROUTES[action](data)
    if isinstance(result, tuple) and isinstance(result[0], bytes):
        result = {"base64":base64.b64encode(result[0]).decode("ascii"),"mime":result[1],"filename":result[2]}
    return json.dumps(native(result), ensure_ascii=False, allow_nan=False)
