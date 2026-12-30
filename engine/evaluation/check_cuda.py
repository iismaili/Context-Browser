"""Check CUDA access independently of the ML framework."""

import ctypes as ct


def check_cuda():
    cuda = ct.CDLL("libcuda.so.1")

    def call(name, *args):
        status = getattr(cuda, name)(*args)
        if status:
            raise RuntimeError(f"{name} failed with CUDA code {status}")

    call("cuInit", 0)
    device = ct.c_int()
    call("cuDeviceGet", ct.byref(device), 0)
    name = ct.create_string_buffer(256)
    call("cuDeviceGetName", name, len(name), device)
    context = ct.c_void_p()
    call("cuDevicePrimaryCtxRetain", ct.byref(context), device)
    try:
        call("cuCtxSetCurrent", context)
        address = ct.c_uint64()
        size = ct.c_size_t(4096)
        call("cuMemAlloc_v2", ct.byref(address), size)
        try:
            call("cuMemsetD8_v2", address, 42, size)
            data = ct.create_string_buffer(size.value)
            call("cuMemcpyDtoH_v2", data, address, size)
            if data.raw != bytes([42]) * size.value:
                raise RuntimeError("GPU memory verification failed")
        finally:
            call("cuMemFree_v2", address)
    finally:
        call("cuDevicePrimaryCtxRelease_v2", device)
    print("CUDA memory test passed:", name.value.decode())


if __name__ == "__main__":
    try:
        check_cuda()
    except (OSError, RuntimeError) as error:
        raise SystemExit(str(error)) from error
