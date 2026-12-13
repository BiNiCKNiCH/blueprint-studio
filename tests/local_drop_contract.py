"""Run actual FileManager methods without Home Assistant dependencies: python3 tests/local_drop_contract.py."""
import ast
import asyncio
import json
import logging
import os
import subprocess
import tempfile
from pathlib import Path
from types import SimpleNamespace

root = Path(__file__).resolve().parents[1]
source = (root / 'custom_components/blueprint_studio/backend/file_manager.py').read_text()
tree = ast.parse(source)
cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == 'FileManager')
selected = [n for n in cls.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in {'list_directory', 'create_folder'}]
util = ast.parse((root / 'custom_components/blueprint_studio/backend/util.py').read_text())
functions = [n for n in util.body if isinstance(n, ast.FunctionDef) and n.name in {'is_path_safe', 'get_safe_path'}]
response = lambda data, status_code=200: SimpleNamespace(status=status_code, body=json.dumps(data).encode())
namespace = {'Path':Path, 'web':SimpleNamespace(Response=object), '_LOGGER':logging.getLogger('test'), 'EXCLUDED_PATTERNS':{'deps','.git','.cache','__pycache__','tts','.git_credential_helper'}, 'json_response':response, 'json_message':lambda message,success=False,status_code=200: response({'success':success,'message':message},status_code)}
module = ast.Module(body=functions + [ast.ClassDef(name='ActualMethods', bases=[], keywords=[], body=selected, decorator_list=[])], type_ignores=[])
exec(compile(ast.fix_missing_locations(module), str(root / 'custom_components/blueprint_studio/backend/file_manager.py'), 'exec'), namespace)
async def run():
    with tempfile.TemporaryDirectory() as name:
        base = Path(name); (base/'deps').mkdir(); (base/'link').symlink_to(base/'deps',target_is_directory=True)
        manager=namespace['ActualMethods'](); manager._get_root_dir=lambda:base
        manager._is_listed_file=lambda _: True
        manager._fire_update=lambda *args:None
        async def executor(fn,*args): return fn(*args)
        manager.hass=SimpleNamespace(async_add_executor_job=executor)
        assert 'deps' not in [f['name'] for f in manager.list_directory('', True)['folders']]
        response = await manager.create_folder('deps', 'operation')
        assert (response.status,json.loads(response.body).get('conflict_kind')) == (409,'directory')
        payload = {'listing':manager.list_directory('', True), 'conflict':{**json.loads(response.body), 'status':response.status}}
        subprocess.run(['node', 'tests/js/folder_drop_controller.mjs'], cwd=root, env={**os.environ, 'LOCAL_DROP_ACTUAL':json.dumps(payload)}, check=True)
        for path in ('../outside','link','link/child'):
            assert (await manager.create_folder(path, 'operation')).status == 403, path
        assert (await manager.create_folder('fresh','operation')).status == 200
        assert (await manager.create_folder('fresh','operation')).status == 409
        async def race_executor(fn, *args):
            (base/'raced').mkdir()
            return fn(*args)
        manager.hass.async_add_executor_job = race_executor
        raced = await manager.create_folder('raced','operation')
        assert raced.status == 409 and json.loads(raced.body)['conflict_kind'] == 'directory'
        manager.hass.async_add_executor_job = executor
        (base/'.secret').mkdir()
        assert '.secret' in [item['name'] for item in manager.list_directory('', True)['folders']]
        (base/'plain').write_text('keep')
        assert (await manager.create_folder('plain','operation')).status == 403
        assert (base/'plain').read_text() == 'keep'
asyncio.run(run())
print('Actual FileManager list and mkdir contracts passed')
