import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const EXPIRES_IN = '7d';

// 签发 token(内容:手机号)
export function signToken(phone: string): string {
  return jwt.sign({ phone }, JWT_SECRET, { expiresIn: EXPIRES_IN });
}

// 校验 token,返回手机号;无效返回 null
export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { phone: string };
    return payload.phone || null;
  } catch {
    return null;
  }
}

// 从 Request 的 Authorization: Bearer <token> 提取手机号;未登录返回 null
export function getPhoneFromRequest(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return verifyToken(auth.slice(7).trim());
}
