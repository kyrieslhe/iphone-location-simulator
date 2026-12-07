"""USB device discovery and a persistent iOS developer location session."""

import asyncio
from contextlib import asynccontextmanager

from pymobiledevice3 import usbmux
from pymobiledevice3.exceptions import (
    ConnectionFailedToUsbmuxdError,
    DeveloperDiskImageServiceError,
    InvalidServiceError,
    PyMobileDevice3Exception,
)
from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
from pymobiledevice3.services.amfi import AmfiService
from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
from pymobiledevice3.services.dvt.instruments.location_simulation import LocationSimulation


class DeviceError(Exception):
    pass


def available(version):
    try:
        major, minor, *_ = (version + ".0").split(".")
        return (int(major), int(minor)) >= (17, 4)
    except (ValueError, TypeError):
        return False


async def inspect_device(usb_device):
    try:
        client = await asyncio.wait_for(
            create_using_usbmux(usb_device.serial, autopair=False, connection_type="USB"), 4
        )
        async with client:
            info = client.short_info
            if info.get("DeviceClass") not in {"iPhone", "iPad"}:
                return None
            version = info.get("ProductVersion") or ""
            return {
                "id": usb_device.serial,
                "name": info.get("DeviceName") or info["DeviceClass"],
                "version": version,
                "supported": available(version),
                "paired": client.paired,
            }
    except (OSError, asyncio.TimeoutError, PyMobileDevice3Exception):
        return None


async def scan():
    try:
        devices = await asyncio.wait_for(usbmux.list_devices(), 5)
    except (ConnectionFailedToUsbmuxdError, OSError, asyncio.TimeoutError) as exc:
        raise DeviceError("无法连接 USB 设备服务。请检查电脑上的 Apple 驱动或 usbmuxd。") from exc
    results = await asyncio.gather(*(inspect_device(device) for device in devices if device.is_usb))
    return [device for device in results if device is not None]


async def paired_device(serial):
    if not isinstance(serial, str) or not 1 <= len(serial) <= 100:
        raise DeviceError("请先选择 USB 设备。")
    try:
        return await create_using_usbmux(serial, connection_type="USB", pair_timeout=15)
    except (OSError, PyMobileDevice3Exception) as exc:
        raise DeviceError("无法连接设备。请解锁 iPhone 或 iPad，确认已信任这台电脑。") from exc


async def reveal(serial):
    client = await paired_device(serial)
    async with client:
        if not await client.get_developer_mode_status():
            await AmfiService(client).reveal_developer_mode_option_in_ui()


@asynccontextmanager
async def location_channel(serial):
    client = await paired_device(serial)
    async with client:
        info = client.short_info
        if info.get("DeviceClass") not in {"iPhone", "iPad"} or not available(info.get("ProductVersion") or ""):
            raise DeviceError("需要通过 USB 连接 iOS 或 iPadOS 17.4 及更新版本的设备。")
        if not await client.get_developer_mode_status():
            raise DeviceError("请在设备的「设置 → 隐私与安全性 → 开发者模式」开启并重启。")
    try:
        async with UserspaceRsdTunnel(serial=serial, remotepairing_fallback=False) as rsd:
            async with DvtProvider(rsd) as dvt, LocationSimulation(dvt) as location:
                yield location
    except (DeveloperDiskImageServiceError, InvalidServiceError) as exc:
        raise DeviceError("无法加载 Apple 开发者服务。请按 README 的步骤挂载开发者镜像后重试。") from exc


class Preview:
    async def set(self, latitude, longitude):
        pass

    async def clear(self):
        pass


@asynccontextmanager
async def preview_channel(_serial):
    yield Preview()
