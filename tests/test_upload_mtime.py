"""Upload modification-time contract."""
import json
from types import SimpleNamespace

import pytest
from custom_components.blueprint_studio.backend import api_files
from custom_components.blueprint_studio.backend.file_manager import FileManager
from custom_components.blueprint_studio.backend.transport_contracts import validate_action


@pytest.mark.parametrize('overwrite', [False, True])
def test_json_upload_preserves_mtime(tmp_path, overwrite):
    path = tmp_path / 'file.txt'
    if overwrite:
        path.write_text('old')
    hass = SimpleNamespace(bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args):
        return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    manager = FileManager(hass, tmp_path)
    data = validate_action('upload_file', {'path': 'file.txt', 'content': 'new', 'overwrite': overwrite, 'last_modified': 946684800123}, transport='post')
    with pytest.raises(StopIteration) as done:
        api_files.upload_file(manager, data).send(None)
    response = done.value.value
    assert response.status == 200 and json.loads(response.body)['success']
    assert path.read_text() == 'new'
    assert path.stat().st_mtime_ns == 946684800123000000


def run(coro):
    with pytest.raises(StopIteration) as done:
        coro.send(None)
    return done.value.value


def test_invalid_timestamp_rejected():
    from custom_components.blueprint_studio.backend.transport_contracts import ValidationError
    for value in (True, '123', 1.2, [], {}):
        with pytest.raises(ValidationError):
            validate_action('upload_file', {'path': 'x', 'content': '', 'last_modified': value}, transport='post')
    assert validate_action('upload_file', {'path': 'x', 'content': '', 'last_modified': -1}, transport='post')['last_modified'] == -1


def test_same_mtime_has_different_content_revision(tmp_path):
    import os
    path = tmp_path / 'file.txt'
    path.write_text('old')
    hass = SimpleNamespace(bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args):
        return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    manager = FileManager(hass, tmp_path)
    before = json.loads(run(manager.read_file('file.txt')).body)
    original_mtime_ns = path.stat().st_mtime_ns
    path.write_text('new')
    os.utime(path, ns=(path.stat().st_atime_ns, original_mtime_ns))
    after = json.loads(run(manager.get_file_stat('file.txt', include_revision=True)).body)
    assert after['mtime'] == before['mtime']
    assert after['revision'] != before['revision']


def test_sftp_handle_setstat_and_failure():
    from custom_components.blueprint_studio.backend.sftp_manager import _set_upload_mtime
    class Handle:
        def __init__(self): self.mtime = 10
        def stat(self): return SimpleNamespace(st_atime=5, st_mtime=self.mtime)
        def utime(self, times): self.mtime = times[1]
    h = Handle()
    assert _set_upload_mtime(h, 946684800000) is None
    assert h.mtime == 946684800
    assert 'rounded' in _set_upload_mtime(h, 946684800123)
    h.utime = lambda times: (_ for _ in ()).throw(OSError('unsupported'))
    assert 'could not be set' in _set_upload_mtime(h, -1000)


def test_local_binary_path_and_metadata_failure(tmp_path, monkeypatch):
    import os
    source = tmp_path / 'spool'
    source.write_bytes(b'\x00\xff')
    hass = SimpleNamespace(bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args): return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    manager = FileManager(hass, tmp_path)
    response = run(manager.upload_file_path('out.bin', source, False, last_modified=-1000))
    assert json.loads(response.body)['success'] and (tmp_path / 'out.bin').stat().st_mtime == -1
    monkeypatch.setattr(os, 'utime', lambda *args, **kwargs: (_ for _ in ()).throw(PermissionError('denied')))
    response = run(manager.upload_file_path('out.bin', source, True, last_modified=0))
    result = json.loads(response.body)
    assert result['success'] and 'metadata_warning' in result
    assert (tmp_path / 'out.bin').read_bytes() == b'\x00\xff'


def test_sftp_upload_real_handle_contract(tmp_path):
    import io
    from contextlib import nullcontext
    from custom_components.blueprint_studio.backend.sftp_manager import SftpManager
    class Handle(io.BytesIO):
        def __init__(self, server, path):
            super().__init__(); self.server = server; self.path = path; self.mtime = 10
        def stat(self): return SimpleNamespace(st_atime=5, st_mtime=self.mtime)
        def utime(self, times):
            if self.server.fail_metadata: raise OSError("unsupported")
            self.mtime = times[1]
        def write(self, data): return super().write(data.encode() if isinstance(data, str) else data)
        def close(self):
            if not self.closed: self.server.files[self.path] = (self.getvalue(), self.mtime)
            super().close()
    class Server:
        def __init__(self): self.files = {}; self.fail_metadata = False
        def stat(self, path):
            if path not in self.files: raise FileNotFoundError(path)
            return SimpleNamespace()
        def open(self, path, mode):
            if "r" in mode: return io.BytesIO(self.files[path][0])
            return Handle(self, path)
        def rename(self, old, new): self.files[new] = self.files.pop(old)
        def posix_rename(self, old, new): self.rename(old, new)
        def remove(self, path): del self.files[path]
    server = Server()
    manager = SftpManager()
    manager._get_connection = lambda *args: nullcontext((None, server))
    assert manager.create_file('h', 22, 'u', {}, '/a', 'text', last_modified=100000)['success']
    assert server.files['/a'] == (b'text', 100)
    source = tmp_path / 'spool'; source.write_bytes(b'\x00\xff')
    result = manager.create_file_from_path('h', 22, 'u', {}, '/a', source, True, last_modified=101000)
    assert result['success'] and server.files['/a'] == (b'\x00\xff', 101)
    import hashlib
    stale = hashlib.sha256(b'text').hexdigest()
    rejected = manager.write_file('h', 22, 'u', {}, '/a', 'editor', expected_revision=stale)
    assert rejected['status_code'] == 409 and server.files['/a'][0] == b'\x00\xff'
    server.fail_metadata = True
    result = manager.create_file_from_path('h', 22, 'u', {}, '/a', source, True, last_modified=101000)
    assert result['success'] and 'metadata_warning' in result and server.files['/a'][0] == b'\x00\xff'


def test_multipart_http_contract_without_network(tmp_path):
    from custom_components.blueprint_studio.backend.api import BlueprintStudioUploadView
    from custom_components.blueprint_studio.backend.sftp_manager import SftpManager
    class Part:
        def __init__(self, name, value): self.name, self.value = name, value
        async def text(self): return self.value
        async def read_chunk(self, size):
            value, self.value = self.value, b''
            return value
    class Reader:
        def __init__(self, parts): self.parts = iter(parts)
        async def next(self): return next(self.parts, None)
    class Request(dict):
        def __init__(self, fields):
            super().__init__(hass_user=SimpleNamespace(is_admin=True, name='test'))
            self.headers = {}; self.app = {'hass': hass}; self.fields = fields
        async def multipart(self): return Reader([Part(*item) for item in self.fields])
    hass = SimpleNamespace(config=SimpleNamespace(path=lambda part: str(tmp_path / part)), bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args): return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    view = BlueprintStudioUploadView(FileManager(hass, tmp_path), SftpManager())
    def request(timestamp):
        fields = [('path', 'data.bin'), ('overwrite', 'true')]
        if timestamp is not None: fields.append(('last_modified', timestamp))
        return Request(fields + [('file', b'\x00\xff')])
    assert run(view.post(request('invalid'))).status == 400
    assert not (tmp_path / 'data.bin').exists()
    assert run(view.post(request('946684800123'))).status == 200
    assert (tmp_path / 'data.bin').stat().st_mtime_ns == 946684800123000000
    assert run(view.post(request(None))).status == 200


def test_save_rejects_same_mtime_changed_content(tmp_path):
    import os
    path = tmp_path / 'file.txt'; path.write_text('old')
    hass = SimpleNamespace(bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args): return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    manager = FileManager(hass, tmp_path)
    previous = json.loads(run(manager.read_file('file.txt')).body)
    mtime = path.stat().st_mtime_ns
    path.write_text('new')
    os.utime(path, ns=(path.stat().st_atime_ns, mtime))
    response = run(manager.write_file('file.txt', 'editor', expected_revision=previous['revision']))
    assert response.status == 409
    assert path.read_text() == 'new'
    assert run(manager.write_file('file.txt', 'legacy')).status == 200


def test_json_binary_legacy_and_metadata_failure(tmp_path, monkeypatch):
    import base64
    import os
    hass = SimpleNamespace(bus=SimpleNamespace(async_fire=lambda *args: None))
    async def executor(func, *args): return func(*args)
    hass.async_add_executor_job = executor
    hass.add_job = lambda func, *args: func(*args)
    manager = FileManager(hass, tmp_path)
    data = {'path': 'file.bin', 'content': base64.b64encode(b'\x00\xff').decode(), 'overwrite': False, 'is_base64': True}
    result = run(api_files.upload_file(manager, validate_action('upload_file', data, transport='post')))
    assert result.status == 200 and (tmp_path / 'file.bin').read_bytes() == b'\x00\xff'
    monkeypatch.setattr(os, 'utime', lambda *args, **kwargs: (_ for _ in ()).throw(PermissionError('denied')))
    data.update(overwrite=True, last_modified=0)
    result = json.loads(run(api_files.upload_file(manager, validate_action('upload_file', data, transport='post'))).body)
    assert result['success'] and 'metadata_warning' in result
    assert (tmp_path / 'file.bin').read_bytes() == b'\x00\xff'


def test_sftp_json_dispatch_passes_timestamp(tmp_path):
    from custom_components.blueprint_studio.backend import api_sftp
    class Sftp:
        def create_file(self, *args):
            assert args[-1] == -1000
            return {'success': True, 'metadata_warning': 'unsupported'}
    async def executor(func, *args): return func(*args)
    hass = SimpleNamespace(async_add_executor_job=executor)
    data = validate_action('sftp_create', {'path': '/x', 'content': 'text', 'last_modified': -1000, 'connection': {'host': 'h', 'username': 'u'}}, transport='sftp')
    response = run(api_sftp.sftp_action(Sftp(), 'sftp_create', data, hass))
    assert response.status == 200 and json.loads(response.body)['metadata_warning'] == 'unsupported'
