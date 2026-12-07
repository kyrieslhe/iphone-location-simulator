"""Validate and sample a location or route at a constant ground speed."""

import math
from bisect import bisect_left

EARTH_RADIUS = 6_371_008.8
MAX_POINTS = 2000


def number(value):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError("请输入有效数字。")
    return float(value)


def coordinate(value):
    if not isinstance(value, list) or len(value) != 2:
        raise ValueError("坐标格式应为 [纬度, 经度]。")
    latitude, longitude = map(number, value)
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise ValueError("纬度范围为 ±90°，经度范围为 ±180°。")
    return latitude, longitude


def distance(start, end):
    lat1, lon1 = map(math.radians, start)
    lat2, lon2 = map(math.radians, end)
    a = math.sin((lat2 - lat1) / 2) ** 2
    a += math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS * math.asin(math.sqrt(max(0, min(1, a))))


def interpolate(start, end, fraction, length):
    lat1, lon1 = map(math.radians, start)
    lat2, lon2 = map(math.radians, end)
    delta_lon = lon2 - lon1
    bearing = math.atan2(
        math.sin(delta_lon) * math.cos(lat2),
        math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(delta_lon),
    )
    angle = length * fraction / EARTH_RADIUS
    latitude = math.asin(max(-1, min(1, math.sin(lat1) * math.cos(angle)
                                    + math.cos(lat1) * math.sin(angle) * math.cos(bearing))))
    longitude = lon1 + math.atan2(math.sin(bearing) * math.sin(angle) * math.cos(lat1),
                                  math.cos(angle) - math.sin(lat1) * math.sin(latitude))
    return math.degrees(latitude), (math.degrees(longitude) + 180) % 360 - 180


class Route:
    def __init__(self, raw_points, speed, loop):
        if not isinstance(raw_points, list) or not 2 <= len(raw_points) <= MAX_POINTS:
            raise ValueError(f"路线需要 2 到 {MAX_POINTS} 个航点。")
        if type(loop) is not bool:
            raise ValueError("请选择单次或循环播放。")
        self.speed = number(speed)
        if not 0.5 <= self.speed <= 200:
            raise ValueError("速度范围为 0.5–200 km/h。")
        self.loop = loop
        self.points = [coordinate(raw_points[0])]
        self.cumulative = [0.0]
        values = [coordinate(point) for point in raw_points[1:]]
        if loop:
            values.append(self.points[0])
        for point in values:
            length = distance(self.points[-1], point)
            if length >= math.pi * EARTH_RADIUS - 1:
                raise ValueError("接近地球两端的航点之间需要添加一个中间航点。")
            if length >= 0.01:
                self.points.append(point)
                self.cumulative.append(self.cumulative[-1] + length)
        self.length = self.cumulative[-1]
        if self.length < 1:
            raise ValueError("路线长度至少为 1 米。")

    def sample(self, elapsed):
        travelled = max(0, elapsed) * self.speed / 3.6
        if self.loop:
            laps, travelled = divmod(travelled, self.length)
        else:
            laps = 0
            travelled = min(travelled, self.length)
        if travelled == 0:
            position = self.points[0]
        elif travelled >= self.length:
            position = self.points[-1]
        else:
            right = bisect_left(self.cumulative, travelled)
            left = right - 1
            length = self.cumulative[right] - self.cumulative[left]
            fraction = (travelled - self.cumulative[left]) / length
            position = interpolate(self.points[left], self.points[right], fraction, length)
        done = not self.loop and travelled >= self.length
        return position, travelled, int(laps), done
