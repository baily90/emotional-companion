import { NextResponse } from 'next/server';
import { signToken } from '@/lib/auth';

// 登录:手机号 + 固定密码 123(临时方案,后续升级真密码)
export async function POST(req: Request) {
  let phone: string, password: string;
  try {
    const body = await req.json();
    phone = body.phone ?? '';
    password = body.password ?? '';
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
  }

  if (!/^1\d{10}$/.test(phone)) {
    return NextResponse.json({ error: '请输入正确的手机号' }, { status: 400 });
  }
  if (password !== '123') {
    return NextResponse.json({ error: '密码错误' }, { status: 401 });
  }

  const token = signToken(phone);
  return NextResponse.json({ token, phone });
}
