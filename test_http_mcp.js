#!/usr/bin/env node
/**
 * 简单的HTTP MCP测试脚本
 * 测试服务器能否正常列出所有工具
 */

const http = require('http');

const BASE_URL = 'http://localhost:8190'; // 使用不同端口避免冲突

async function testMCPServer() {
  // 测试健康检查
  console.log('Testing health endpoint...');
  const healthUrl = `${BASE_URL}/health`;
  
  return new Promise((resolve, reject) => {
    const req = http.get(healthUrl, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('Health check response:', data);
        try {
          const health = JSON.parse(data);
          if (health.status === 'ok') {
            console.log('✅ Health check passed');
            resolve(true);
          } else {
            console.log('❌ Health check failed');
            resolve(false);
          }
        } catch (e) {
          console.log('❌ Failed to parse health response');
          resolve(false);
        }
      });
    });

    req.on('error', (err) => {
      console.log('❌ Health check error:', err.message);
      resolve(false);
    });
    
    req.setTimeout(5000, () => {
      req.destroy();
      console.log('❌ Health check timeout');
      resolve(false);
    });
  });
}

async function testListTools() {
  console.log('\nTesting MCP tools/list...');
  
  const mcpRequest = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {}
  };

  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('Tools list response:', data);
        try {
          const response = JSON.parse(data);
          if (response.result && response.result.tools) {
            const tools = response.result.tools;
            console.log(`✅ Found ${tools.length} tools:`);
            tools.forEach(tool => {
              console.log(`   - ${tool.name}: ${tool.description}`);
            });
            resolve({ success: true, toolCount: tools.length, tools });
          } else {
            console.log('❌ Invalid tools list response');
            resolve({ success: false, toolCount: 0 });
          }
        } catch (e) {
          console.log('❌ Failed to parse tools response:', e.message);
          resolve({ success: false, toolCount: 0 });
        }
      });
    });

    req.on('error', (err) => {
      console.log('❌ Tools list error:', err.message);
      resolve({ success: false, toolCount: 0 });
    });
    
    req.setTimeout(10000, () => {
      req.destroy();
      console.log('❌ Tools list timeout');
      resolve({ success: false, toolCount: 0 });
    });

    req.write(JSON.stringify(mcpRequest));
    req.end();
  });
}

async function main() {
  console.log('Starting HTTP MCP Server test...');
  
  // 先设置环境变量，使用不同的端口
  process.env.PORT = '8190';
  process.env.PROJECT_ROOT = '/tmp';
  
  // 启动服务器
  console.log('Starting MCP server on port 8190...');
  const { spawn } = require('child_process');
  const serverProcess = spawn('node', ['build/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: '8190', PROJECT_ROOT: '/tmp' }
  });

  // 等待服务器启动
  await new Promise(resolve => setTimeout(resolve, 3000));

  // 测试健康检查
  const healthOk = await testMCPServer();
  if (!healthOk) {
    console.log('\n❌ Health check failed, cannot continue');
    serverProcess.kill();
    process.exit(1);
  }

  // 测试工具列表
  const toolsResult = await testListTools();
  
  // 停止服务器
  serverProcess.kill();
  
  if (toolsResult.success) {
    console.log(`\n✅ Test PASSED: Server has ${toolsResult.toolCount} tools`);
    process.exit(0);
  } else {
    console.log('\n❌ Test FAILED: Could not list tools');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Test error:', err);
  process.exit(1);
});