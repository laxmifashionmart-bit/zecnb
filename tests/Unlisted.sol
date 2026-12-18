// SPDX-License-Identifier: MIT
pragma solidity ^0.9.0;
// Mintable only in the isolated acceptance harness.
interface TokenLike { function transfer(address,uint) external returns(bool); }
interface V2Factory {function createPair(address,address) external returns(address);}
interface V2Pair {function mint(address) external returns(uint);}
interface V3Factory {function createPool(address,address,uint24) external returns(address);}
interface V3Pool {
 function initialize(uint160) external;
 function mint(address,int24,int24,uint128,bytes calldata) external returns(uint,uint);
}
contract Unlisted {
 string public constant symbol="IRIS";
 string public constant name="Iris test token";
 uint8 public immutable decimals;
 uint public totalSupply;
 uint public immutable restriction;
 address public pool;
 address public quote;
 mapping(address=>uint) public balanceOf;
 mapping(address=>mapping(address=>uint)) public allowance;
 event Transfer(address indexed from,address indexed to,uint amount);
 event Approval(address indexed owner,address indexed spender,uint amount);
 constructor(uint8 d,uint r){
  decimals=d;restriction=r;totalSupply=5000000*10**uint(d);
  balanceOf[address(this)]=totalSupply;
  emit Transfer(address(0),address(this),totalSupply);
 }
 function initialize(address factory,address other,bool v3,uint depth) external {
  require(pool==address(0));quote=other;
  if(v3){
   pool=V3Factory(factory).createPool(address(this),other,500);
   uint160 scale=uint160(10**((18-uint(decimals))/2));
   V3Pool(pool).initialize(address(this)<other?uint160(2**96)*scale:uint160(2**96)/scale);
   V3Pool(pool).mint(msg.sender,-887270,887270,uint128(depth*10**((18+uint(decimals))/2)),"");
  }else{
   pool=V2Factory(factory).createPair(address(this),other);
   move(address(this),pool,depth*10**uint(decimals));
   TokenLike(other).transfer(pool,depth*1 ether);
   V2Pair(pool).mint(msg.sender);
  }
 }
 function pancakeV3MintCallback(uint a,uint b,bytes calldata) external {
  require(msg.sender==pool);
  move(address(this),pool,address(this)<quote?a:b);
  TokenLike(quote).transfer(pool,address(this)<quote?b:a);
 }
 function approve(address spender,uint amount) external returns(bool){
  allowance[msg.sender][spender]=amount;emit Approval(msg.sender,spender,amount);return true;
 }
 function transfer(address to,uint amount) external returns(bool){move(msg.sender,to,amount);return true;}
 function transferFrom(address from,address to,uint amount) external returns(bool){
  allowance[from][msg.sender]-=amount;move(from,to,amount);return true;
 }
 function move(address from,address to,uint amount) internal {
  if(restriction==1&&from!=address(this))require(to!=pool);
  balanceOf[from]-=amount;
  if(restriction==2&&from==pool)amount-=amount/10;
  balanceOf[to]+=amount;emit Transfer(from,to,amount);
 }
}
