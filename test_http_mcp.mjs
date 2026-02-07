#!/usr/bin/env node
/**
 * 简单的HTTP MCP测试脚本
 * 测试服务器能否正常列出所有工具
 */

import http from 'http';

const BASE_URL = 'http://localhost:8190'; // 使用不同端口避免冲突
let sessionId = null;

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

function parseSSE(data) {
  // 解析Server-Sent Events格式
  const lines = data.split('\n');
  let jsonData = null;
  
  for (const line of lines) {
    if (line.startsWith('data: ')) {
      const jsonStr = line.substring(6);
      try {
        jsonData = JSON.parse(jsonStr);
      } catch (e) {
        // 忽略解析错误
      }
    }
  }
  
  return jsonData;
}

async function initializeSession() {
  console.log('\nInitializing MCP session...');
  
  const initRequest = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {
        roots: {
          listChanged: true
        },
        sampling: {}
      },
      clientInfo: {
        name: 'test-client',
        version: '1.0.0'
      }
    }
  };

  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      }
    }, (res) => {
      // 从响应头获取session ID
      sessionId = res.headers['mcp-session-id'] || res.headers['x-session-id'];
      console.log('Session ID:', sessionId);
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('Initialize raw response:', data);
        const response = parseSSE(data);
        console.log('Initialize parsed response:', JSON.stringify(response, null, 2));
        if (response && response.result) {
          console.log('✅ Session initialized');
          resolve(true);
        } else {
          console.log('❌ Initialize failed');
          resolve(false);
        }
      });
    });

    req.on('error', (err) => {
      console.log('❌ Initialize error:', err.message);
      resolve(false);
    });
    
    req.setTimeout(10000, () => {
      req.destroy();
      console.log('❌ Initialize timeout');
      resolve(false);
    });

    req.write(JSON.stringify(initRequest));
    req.end();
  });
}

async function testListTools() {
  console.log('\nTesting MCP tools/list...');
  
  const mcpRequest = {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {}
  };

  return new Promise((resolve, reject) => {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    };
    
    // 添加session ID到请求头
    if (sessionId) {
      headers['mcp-session-id'] = sessionId;
    }
    
    const req = http.request(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('Tools list raw response:', data);
        const response = parseSSE(data);
        console.log('Tools list parsed response:', JSON.stringify(response, null, 2));
        if (response && response.result && response.result.tools) {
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
  const { spawn } = await import('child_process');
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

  // 初始化会话
  const initOk = await initializeSession();
  if (!initOk) {
    console.log('\n❌ Session initialization failed, cannot continue');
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
