import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/core/index.js';
import { encodeContent } from '@cocreate/utils/file';

test('file AST globals directly delegate to shared conversion helpers', async () => {
    assert.equal(await evaluate({ executeAST: '$encodeContent' }), encodeContent);
    {
        assert.equal(await evaluate({ executeAST: { $encodeContent: { value: [0, 255], format: 'base64' } } }), 'AP8=');
        assert.deepEqual(await evaluate({ executeAST: { $decodeContent: { value: 'AP8=', encoding: 'base64', format: 'bytes' } } }), Uint8Array.of(0, 255));
        assert.equal(await evaluate({ executeAST: { $getContentType: { pathname: 'image.PNG' } } }), 'image/png');
        assert.equal(await evaluate({ executeAST: { $getExtension: { contentType: 'image/jpeg' } } }), '.jpg');
        assert.deepEqual(await evaluate({ executeAST: { $getExtensions: { contentType: 'image/jpeg' } } }), ['.jpg', '.jpeg']);
        assert.equal(await evaluate({ executeAST: { $isTextContentType: 'image/svg+xml' } }), true);
    }
});

test('async AST awaits File/Blob conversion', async () => {
    const file = new Blob([Uint8Array.of(0, 255)], { type: 'image/png' });
    assert.equal(await evaluate({ executeAST: { $encodeContent: { value: '$file', format: 'base64' } }, sandbox: { file } }), 'AP8=');
});
