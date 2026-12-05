#!/usr/bin/env python3
"""Writes the glTF camera used by tests/cases/camera_path.mcs: a camera that flies 8 blocks along +X in 1 s
while turning from looking south (+Z) over east (+X) to straight down."""
import base64
import json
import math
import os
import struct


def quat(yaw, pitch):
    """glTF rotation of a camera (looking -Z) that Minecraft sees as yaw / pitch."""
    a = math.radians(180 - yaw) / 2          # about +Y
    b = math.radians(-pitch) / 2             # then about the camera's own X
    ya, wa, xb, wb = math.sin(a), math.cos(a), math.sin(b), math.cos(b)
    return (wa * xb, ya * wb, -ya * xb, wa * wb)


times = [0.0, 0.5, 1.0]
positions = [(0, 0, 0), (4, 1, 0), (8, 0, 0)]
rotations = [quat(0, 0), quat(-90, 0), quat(-90, 90)]
blob = struct.pack('<3f', *times) + b''.join(struct.pack('<3f', *p) for p in positions) + b''.join(struct.pack('<4f', *q) for q in rotations)
gltf = {
    'asset': {'version': '2.0'},
    'scene': 0, 'scenes': [{'nodes': [0]}],
    'nodes': [{'name': 'Camera', 'camera': 0}],
    'cameras': [{'type': 'perspective', 'perspective': {'yfov': 1.0, 'znear': 0.1}}],
    'animations': [{'channels': [{'sampler': 0, 'target': {'node': 0, 'path': 'translation'}}, {'sampler': 1, 'target': {'node': 0, 'path': 'rotation'}}],
                    'samplers': [{'input': 0, 'output': 1}, {'input': 0, 'output': 2}]}],
    'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'SCALAR', 'min': [0], 'max': [1]},
                  {'bufferView': 1, 'componentType': 5126, 'count': 3, 'type': 'VEC3'},
                  {'bufferView': 2, 'componentType': 5126, 'count': 3, 'type': 'VEC4'}],
    'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 12}, {'buffer': 0, 'byteOffset': 12, 'byteLength': 36},
                    {'buffer': 0, 'byteOffset': 48, 'byteLength': 48}],
    'buffers': [{'byteLength': len(blob), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(blob).decode()}],
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases', 'camera_path.gltf')
json.dump(gltf, open(out, 'w'), indent=1)
