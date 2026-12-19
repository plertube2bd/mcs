"""Camera maths shared by the view and the interaction modules (Minecraft angles: yaw 0 = south/+z, 90 = west; pitch + = down)."""
from math import cos, radians, sin


def basis(yaw, pitch):
    """(forward, right, up) unit vectors."""
    sy, cy, sp, cp = sin(radians(yaw)), cos(radians(yaw)), sin(radians(pitch)), cos(radians(pitch))
    return (-sy * cp, -sp, cy * cp), (-cy, 0.0, -sy), (-sy * sp, cp, cy * sp)


def eye_of(game):
    """(x, y, z, yaw, pitch) of the player's eyes, or None before /join."""
    p = game.player
    if p is None:
        return None
    x, y, z = p.data['Pos']
    yaw, pitch = p.data.get('Rotation', [0.0, 0.0])
    return x, y + 1.62, z, yaw, pitch
